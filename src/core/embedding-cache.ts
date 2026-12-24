/**
 * The in-memory copy of the index that search reads.
 *
 * Reading it takes seconds and gigabytes on a large library, so it is kept
 * until something writes to the index. Nothing expires it: every write path has
 * to call invalidate(), or searches stay wrong until Zotero restarts.
 */

import type { TextSourceType } from './vector-store-sqlite';

export interface CachedEmbedding {
  itemPk: number;
  libraryKey: string;
  itemKey: string;
  /** @deprecated Compatibility field: current local Zotero ID, or -1 for orphans. */
  itemId?: number;
  chunkIndex: number;
  title: string;
  textSource: TextSourceType;
  modelId: string;
  embedding: Float32Array;
  pageNumber?: number;
  paragraphIndex?: number;
  noteKey?: string;
}

export class EmbeddingCache {
  /** Raised by every write. A load belongs to the generation it started in. */
  private generation = 0;
  private rows: CachedEmbedding[] | null = null;
  private pending: Promise<CachedEmbedding[]> | null = null;

  constructor(
    private load: () => Promise<CachedEmbedding[]>,
    private resolveIds: (rows: CachedEmbedding[]) => void,
  ) {}

  async get(): Promise<CachedEmbedding[]> {
    const rows = this.rows ?? await (this.pending ?? this.startLoad());
    // A paper with no local item when it was read (not synced yet, group not
    // joined) can gain one without any write to the index.
    const unresolved = rows.filter((r) => r.itemId === undefined || r.itemId < 0);
    if (unresolved.length > 0) this.resolveIds(unresolved);
    return rows;
  }

  invalidate(): void {
    this.generation++;
    this.rows = null;
    this.pending = null;
  }

  private startLoad(): Promise<CachedEmbedding[]> {
    const generation = this.generation;
    const pending = this.load().then(
      (rows) => {
        // Overtaken by a write: good enough for those already waiting, not to keep.
        if (generation === this.generation) {
          this.rows = rows;
          this.pending = null;
        }
        return rows;
      },
      (error) => {
        if (generation === this.generation) this.pending = null;
        throw error;
      },
    );
    this.pending = pending;
    return pending;
  }
}
