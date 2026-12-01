/**
 * Pure decisions behind the index-integrity fixes of 1.23.0.
 *
 * - #53: an item with failed chunks must never be recorded as indexed, or every
 *   later run skips it on an unchanged hash and the missing passages are never
 *   retried. planBatchWrites() decides what a batch with failures may write.
 * - The "Verify and Repair Index" pass re-extracts every indexed item the way
 *   it was indexed and rewrites only items whose stored chunks no longer match:
 *   changed text (#68, any extractor change), missing chunks (#53), note chunks
 *   without a note_key (#52). repairReasons() is that comparison.
 * - The repair is offered once per model after updating; the offer state lives
 *   in two JSON prefs read through parseVersionMap().
 *
 * No Zotero access here: everything is unit-tested in Node.
 */

/** Bump to offer the repair again to every user, for every model. */
export const REPAIR_VERSION = 1;

/**
 * text_source values that carry document body text, as opposed to the
 * title/abstract summary chunk or a child note. 'fulltext' is not produced by
 * the current chunker but is a stored value in older indexes.
 */
export const DOCUMENT_TEXT_SOURCES: ReadonlySet<string> = new Set(['content', 'methods', 'findings', 'fulltext']);

/** Chunk ids are `${itemId}_${chunkIndex}`. NaN when the id is malformed. */
export function itemIdFromChunkId(chunkId: string): number {
  const cut = chunkId.lastIndexOf('_');
  if (cut <= 0) return NaN;
  const head = chunkId.slice(0, cut);
  return /^\d+$/.test(head) ? Number(head) : NaN;
}

export interface BatchWritePlan {
  /** Chunks to write. */
  writeChunkIds: Set<string>;
  /** Items written without an item_models row: first-time items with a failed chunk. */
  skipItemModelsFor: Set<number>;
  /** Already-indexed items with a failed chunk: nothing written, old chunks and row kept. */
  keptOldItemIds: Set<number>;
}

/**
 * What a batch may write once embedding is done (#53).
 *
 * - No failure: every embedded chunk, plus the item_models row.
 * - Failure on an item indexed for the first time under the model: its good
 *   chunks are written so they are searchable meanwhile, but no item_models
 *   row, so the item still counts as not indexed and the next run retries it.
 * - Failure on an item that already has a row for the model: nothing at all.
 *   Its old chunks and row stay, so coverage never gets worse than before the
 *   run, and the old hash makes the next repair or edit retry it.
 */
export function planBatchWrites(input: {
  items: Array<{ itemId: number; chunkIds: string[] }>;
  embedded: ReadonlySet<string>;
  failedItemIds: ReadonlySet<number>;
  alreadyIndexedIds: ReadonlySet<number>;
}): BatchWritePlan {
  const plan: BatchWritePlan = { writeChunkIds: new Set(), skipItemModelsFor: new Set(), keptOldItemIds: new Set() };
  for (const { itemId, chunkIds } of input.items) {
    const failed = input.failedItemIds.has(itemId);
    if (failed && input.alreadyIndexedIds.has(itemId)) {
      plan.keptOldItemIds.add(itemId);
      continue;
    }
    if (failed) plan.skipItemModelsFor.add(itemId);
    for (const id of chunkIds) {
      if (input.embedded.has(id)) plan.writeChunkIds.add(id);
    }
  }
  return plan;
}

/** What the store holds for one item under one model. */
export interface StoredItemProfile {
  contentHash: string | null;
  chunkCount: number;
  /** Chunk count per text_source. */
  sourceCounts: Record<string, number>;
  /** Note chunks written before schema v10, which cannot open their note. */
  nullNoteKeyCount: number;
}

/**
 * The mode the item was indexed in, read from its own chunks. The library-wide
 * indexingMode metadata is the last bulk run's mode, not each item's.
 */
export function inferIndexedMode(p: StoredItemProfile): 'full' | 'abstract' {
  for (const [source, count] of Object.entries(p.sourceCounts)) {
    if (count > 0 && DOCUMENT_TEXT_SOURCES.has(source)) return 'full';
  }
  return 'abstract';
}

/**
 * A repair keeps the notes an item already has and adds none: adding notes to
 * existing items is "Add Note Text to Existing Items", whatever indexNotes says.
 */
export function shouldIncludeNotes(p: StoredItemProfile): boolean {
  return (p.sourceCounts.note || 0) > 0;
}

export type RepairReason = 'content-changed' | 'chunk-count-differs' | 'note-links-missing';

/** Why an item must be rewritten; empty means it is left untouched. */
export function repairReasons(
  p: StoredItemProfile,
  extracted: { contentHash: string; chunkCount: number },
): RepairReason[] {
  const reasons: RepairReason[] = [];
  if (p.contentHash !== extracted.contentHash) reasons.push('content-changed');
  if (p.chunkCount !== extracted.chunkCount) reasons.push('chunk-count-differs');
  if (p.nullNoteKeyCount > 0) reasons.push('note-links-missing');
  return reasons;
}

/**
 * A full-mode re-extraction that yields no document text for an item with a
 * PDF attachment means the PDF could not be read right now (a linked file on an
 * unmounted volume, a sync in progress), not that the paper has no text.
 * Replacing its chunks would strip its full text, so the item is kept as is.
 */
export function keepExistingOnEmptyFullExtraction(
  mode: 'full' | 'abstract',
  extractedHasDocumentChunks: boolean,
  itemHasPdf: boolean,
): boolean {
  return mode === 'full' && itemHasPdf && !extractedHasDocumentChunks;
}

/**
 * A Full Document item with a PDF or snapshot whose file is not on this
 * computer right now (a linked file on a disconnected drive, a file the sync
 * has not downloaded) cannot be read the way it was indexed. For a PDF,
 * Zotero hands back its full-text cache instead, which is chunked with
 * estimated page numbers; a missing snapshot gives no text at all, and the next repair would
 * then take the item for abstract-only. Either way the item is kept as is.
 *
 * `documentFileExists` has one entry per PDF or snapshot attachment.
 */
export function keepExistingWhenFileMissing(
  mode: 'full' | 'abstract',
  documentFileExists: readonly boolean[],
): boolean {
  return mode === 'full' && documentFileExists.some((exists) => !exists);
}

/** A repair runs only for the model it was started for. */
export function canRunRepair(scopeModelId: string, activeModelId: string): boolean {
  return !!scopeModelId && scopeModelId === activeModelId;
}

/** Read a `modelId -> version` pref; anything malformed reads as empty. */
export function parseVersionMap(raw: unknown): Record<string, number> {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
  }
  return out;
}

/**
 * Whether to ask the user about the repair for the active model.
 * A model with nothing indexed is built from scratch by this version and never
 * needs the repair, so it is marked done without asking.
 */
export function decideRepairOffer(s: {
  done: Record<string, number>;
  offered: Record<string, number>;
  modelId: string;
  indexedCount: number;
}): 'offer' | 'mark-done' | 'nothing' {
  if ((s.done[s.modelId] || 0) >= REPAIR_VERSION) return 'nothing';
  if (s.indexedCount === 0) return 'mark-done';
  if ((s.offered[s.modelId] || 0) >= REPAIR_VERSION) return 'nothing';
  return 'offer';
}

/**
 * Seconds per item for the repair estimate, by how the item was indexed.
 *
 * Full Document: the full repair of a 2,601-item library upgrading from 1.22.8
 * (2,041 Full Document items) took 6,222 s on 2026-12-01, about 3 s per Full
 * Document item, on a 14-thread Apple Silicon Mac. Re-extracting a PDF is the
 * smaller part (about 0.3 s for one of up to 40 pages); the rest is
 * re-embedding and writing. The #68 chunker keeps or drops paragraphs the old
 * one did not, which moves the boundaries of the chunks after them, and a
 * chunk whose text moved is new text to the reuse lookup (23,305 of the
 * 148,060 passages rewritten were embedded again).
 * Abstract-only: no PDF and no #68 change, so little more than a lookup.
 */
export const REPAIR_SECONDS_PER_FULL_TEXT_ITEM = 3;
export const REPAIR_SECONDS_PER_OTHER_ITEM = 0.2;

/** Whole minutes, never below one, for the confirm and offer dialogs. */
export function estimateRepairMinutes(counts: { fullText: number; other: number }): number {
  const seconds = counts.fullText * REPAIR_SECONDS_PER_FULL_TEXT_ITEM
    + counts.other * REPAIR_SECONDS_PER_OTHER_ITEM;
  return Math.max(1, Math.ceil(seconds / 60));
}

/** Dialog arguments: minutes, plus whole hours from 90 minutes on (0 below). */
export function repairDurationArgs(minutes: number): { minutes: number; hours: number } {
  return { minutes, hours: minutes >= 90 ? Math.round(minutes / 60) : 0 };
}

/** A completed pass records the model as done; a cancelled one does not. */
export function recordRepairOutcome(
  done: Record<string, number>,
  modelId: string,
  completed: boolean,
): Record<string, number> {
  return completed ? { ...done, [modelId]: REPAIR_VERSION } : { ...done };
}

export interface RepairSummary {
  checked: number;
  repaired: number;
  untouched: number;
  /** Deleted or trashed since the run was planned. */
  skippedMissing: number;
  /** Extraction returned nothing. */
  skippedUnreadable: number;
  /** PDF unreachable: document chunks kept rather than replaced by a summary. */
  keptUnreachable: number;
  /** A chunk failed to embed: old chunks kept, retried on the next run. */
  retryLater: number;
  reasons: Record<RepairReason, number>;
  chunksEmbedded: number;
  chunksReused: number;
}

export function emptyRepairSummary(): RepairSummary {
  return {
    checked: 0,
    repaired: 0,
    untouched: 0,
    skippedMissing: 0,
    skippedUnreadable: 0,
    keptUnreachable: 0,
    retryLater: 0,
    reasons: { 'content-changed': 0, 'chunk-count-differs': 0, 'note-links-missing': 0 },
    chunksEmbedded: 0,
    chunksReused: 0,
  };
}
