/**
 * Self-test suite for the "Verify and Repair Index" pass (#53, #52, #68).
 *
 * Works on real indexed items that the repair would leave untouched (their
 * repair-style extraction matches the store), damages one aspect of each, runs
 * the repair on just those items and checks it put them back. Every damage is
 * one the repair itself undoes, and a final pass re-runs it as a safety net.
 *
 * runIndexRepair lives in index.ts (it needs the embedding helpers there), so
 * it is reached through Zotero.ZotSeek._runIndexRepair rather than imported.
 */

import { selfTest, scenario, assertEq, assertTrue, Scenario } from '../self-test';
import { getActiveModelId } from '../../core/model-registry';
import { textExtractor } from '../../core/text-extractor';
import { localItemIDFromIdentity } from '../../core/identity-resolver';
import { vectorStoreSQLite } from '../../core/vector-store-sqlite';
import { getChunkOptionsFromPrefs } from '../../utils/chunker';
import { inferIndexedMode, shouldIncludeNotes, repairReasons } from '../../core/index-integrity';

declare const Zotero: any;

const DB = 'zotseek';

interface Candidate { item: any; pk: number; count: number; notes: number; full: boolean; distinct: boolean }

/** Recent items the repair would leave untouched, so damage is the only change. */
async function findUntouched(modelId: string, limit: number): Promise<Candidate[]> {
  const sql = (col: string) =>
    `SELECT ${col} FROM ${DB}.items i JOIN ${DB}.item_models im ON im.item_pk = i.item_pk
      WHERE im.model_id = ? AND i.library_key != 'orphan'
        AND (SELECT COUNT(*) FROM ${DB}.chunks c WHERE c.item_pk = i.item_pk AND c.model_id = ?) BETWEEN 2 AND 30
      ORDER BY i.item_pk DESC LIMIT ?`;
  const [pks, libs, keys] = await Promise.all(
    ['i.item_pk', 'i.library_key', 'i.item_key'].map((c) =>
      Zotero.DB.columnQueryAsync(sql(c), [modelId, modelId, limit]).then((r: any) => r || []))
  );
  const out: Candidate[] = [];
  for (let i = 0; i < pks.length; i++) {
    const id = localItemIDFromIdentity({ libraryKey: libs[i], itemKey: keys[i] });
    const item = id != null ? Zotero.Items.get(id) : null;
    if (!item || item.deleted) continue;
    const p = await vectorStoreSQLite.getItemChunkProfile(libs[i], keys[i], modelId);
    if (!p || p.nullNoteKeyCount > 0) continue;
    const mode = inferIndexedMode(p);
    const fresh = await textExtractor.extractChunksFromItem(item, mode, {
      ...getChunkOptionsFromPrefs(Zotero), includeNotes: shouldIncludeNotes(p),
    });
    if (!fresh || repairReasons(p, { contentHash: fresh.contentHash, chunkCount: fresh.chunks.length }).length) continue;
    // Repeated chunk text (a page footer on every page of a scanned PDF) is
    // reused across positions, so the missing-chunk scenario needs distinct text.
    const distinct = Number(await Zotero.DB.valueQueryAsync(
      `SELECT COUNT(DISTINCT chunk_text) FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ?`, [pks[i], modelId]));
    out.push({
      item, pk: Number(pks[i]), count: p.chunkCount, notes: p.sourceCounts.note || 0,
      full: mode === 'full', distinct: distinct === p.chunkCount,
    });
  }
  return out;
}

async function chunkCount(pk: number, modelId: string): Promise<number> {
  return Number(await Zotero.DB.valueQueryAsync(
    `SELECT COUNT(*) FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ?`, [pk, modelId]));
}
async function indexedAt(pk: number, modelId: string): Promise<string | null> {
  const v = await Zotero.DB.valueQueryAsync(
    `SELECT indexed_at FROM ${DB}.item_models WHERE item_pk = ? AND model_id = ?`, [pk, modelId]);
  return v ? String(v) : null;
}

const DONE_PREF = 'zotseek.repair.done';
const OFFERED_PREF = 'zotseek.repair.offered';

/**
 * The one-time offer, with an injected confirm and a stub plugin so no dialog
 * opens and no repair runs. Both prefs are restored afterwards.
 */
async function offerScenario(modelId: string): Promise<Scenario> {
  return scenario('the repair is offered once per model', async () => {
    const offer = Zotero.ZotSeek?._maybeOfferRepair;
    assertTrue(typeof offer === 'function', 'Zotero.ZotSeek._maybeOfferRepair is not a function');
    const saved = [DONE_PREF, OFFERED_PREF].map((k) => Zotero.Prefs.get(k, true));
    const reset = () => { for (const k of [DONE_PREF, OFFERED_PREF]) Zotero.Prefs.clear(k, true); };
    const read = (k: string) => JSON.parse(Zotero.Prefs.get(k, true) || '{}');
    let ran = 0;
    let indexing = false;
    const plugin = { isIndexing: () => indexing, runRepair: async () => { ran++; } };
    try {
      reset();
      assertEq(await offer(plugin, vectorStoreSQLite, () => false), 'offered', 'first start offers');
      assertEq(await offer(plugin, vectorStoreSQLite, () => false), 'nothing', 'second start does not');
      assertEq(read(OFFERED_PREF)[modelId], 1, 'offer recorded for the model');
      assertEq(read(DONE_PREF)[modelId], undefined, 'Later does not mark it done');
      assertEq(ran, 0, 'Later runs nothing');

      reset();
      assertEq(await offer(plugin, vectorStoreSQLite, () => true), 'offered', 'offered again after reset');
      assertEq(ran, 1, 'Check now starts the repair');

      reset();
      indexing = true;
      assertEq(await offer(plugin, vectorStoreSQLite, () => true), 'nothing', 'not while indexing');
      assertEq(read(OFFERED_PREF)[modelId], undefined, 'and nothing recorded, so it is offered later');
      indexing = false;

      reset();
      const emptyStore = { countIndexedItems: async () => 0 };
      assertEq(await offer(plugin, emptyStore, () => true), 'marked-done', 'an empty model is not asked');
      assertEq(read(DONE_PREF)[modelId], 1, 'and is marked done');
    } finally {
      [DONE_PREF, OFFERED_PREF].forEach((k, i) => {
        if (saved[i] == null) Zotero.Prefs.clear(k, true);
        else Zotero.Prefs.set(k, saved[i], true);
      });
    }
  });
}

selfTest.register('task-53-repair', async () => {
  const modelId = getActiveModelId();
  const run = Zotero.ZotSeek?._runIndexRepair;
  if (typeof run !== 'function') {
    // Fail without touching any data.
    return [await scenario('runIndexRepair is exposed', async () => {
      throw new Error('Zotero.ZotSeek._runIndexRepair is not a function');
    })];
  }
  const repair = (items: any[], model = modelId) =>
    run({ store: vectorStoreSQLite, logger: { info() {}, warn() {}, debug() {} }, modelId: model, items });

  const pool = await findUntouched(modelId, 60);
  const full = pool.find((c) => c.full && c.distinct && c.count >= 5 && c.notes === 0);
  const noted = pool.find((c) => c.notes > 0 && c !== full);
  const plain = pool.find((c) => c !== full && c !== noted);
  const taken = (c: Candidate) => [full, noted, plain].includes(c);
  const offline = pool.find((c) => c.full && c.count >= 3 && c.notes === 0 && !taken(c));
  const deferred = pool.find((c) => !taken(c) && c !== offline);
  const results: Scenario[] = [];

  try {
    results.push(await scenario('missing chunks are restored (#53)', async () => {
      assertTrue(!!full, 'needs an untouched full-mode item with 5+ distinct chunks and no notes');
      await Zotero.DB.queryAsync(
        `DELETE FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ?
           AND chunk_index IN (SELECT chunk_index FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ?
                               ORDER BY chunk_index DESC LIMIT 2)`,
        [full!.pk, modelId, full!.pk, modelId]);
      assertEq(await chunkCount(full!.pk, modelId), full!.count - 2, 'damage applied');
      const { summary, completed } = await repair([full!.item]);
      assertTrue(completed, 'run completed');
      assertEq(await chunkCount(full!.pk, modelId), full!.count, 'chunk count restored');
      assertEq(summary.reasons['chunk-count-differs'], 1, 'reason counted');
      assertEq(summary.repaired, 1, 'repaired');
      assertEq(summary.chunksEmbedded, 2, 'only the two missing chunks were embedded');
    }));

    results.push(await scenario('note links are restored without embedding (#52)', async () => {
      assertTrue(!!noted, 'needs an untouched item with note chunks');
      await Zotero.DB.queryAsync(
        `UPDATE ${DB}.chunks SET note_key = NULL WHERE item_pk = ? AND model_id = ? AND text_source = 'note'`,
        [noted!.pk, modelId]);
      const { summary } = await repair([noted!.item]);
      const nulls = Number(await Zotero.DB.valueQueryAsync(
        `SELECT COUNT(*) FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ? AND text_source = 'note' AND note_key IS NULL`,
        [noted!.pk, modelId]));
      assertEq(nulls, 0, 'every note chunk has its note_key back');
      assertEq(summary.reasons['note-links-missing'], 1, 'reason counted');
      assertEq(summary.chunksEmbedded, 0, 'everything reused');
      assertEq(await chunkCount(noted!.pk, modelId), noted!.count, 'chunk count unchanged');
    }));

    results.push(await scenario('an unchanged item is not written', async () => {
      assertTrue(!!plain, 'needs a third untouched item');
      const before = await indexedAt(plain!.pk, modelId);
      const { summary } = await repair([plain!.item]);
      assertEq(await indexedAt(plain!.pk, modelId), before, 'indexed_at not bumped');
      assertEq(summary.untouched, 1, 'counted as untouched');
      assertEq(summary.repaired, 0, 'nothing repaired');
    }));

    results.push(await scenario('a trashed or vanished item is skipped and counted', async () => {
      // A stand-in rather than a real trashed item: creating and erasing one
      // would sync a create and a delete through the user's real library.
      const trashed = { id: 0, key: 'ZZT53DEL', libraryID: Zotero.Libraries.userLibraryID, deleted: true };
      const { summary, completed } = await repair([trashed, null]);
      assertTrue(completed, 'run completed');
      assertEq(summary.skippedMissing, 2, 'both skipped');
      assertEq(summary.checked, 0, 'nothing checked');
    }));

    results.push(await scenario('a run for another model writes nothing', async () => {
      assertTrue(!!plain, 'needs a third untouched item');
      const before = await indexedAt(plain!.pk, modelId);
      const { summary, completed } = await repair([plain!.item], 'no-such-model');
      assertEq(completed, false, 'not completed');
      assertEq(summary.checked, 0, 'nothing checked');
      assertEq(await indexedAt(plain!.pk, modelId), before, 'indexed_at not bumped');
    }));
    results.push(await offerScenario(modelId));

    results.push(await scenario('a Full Document item whose file is not on this computer is kept as is', async () => {
      assertTrue(!!offline, 'needs an untouched full-mode item with 3+ chunks and no notes');
      // A linked PDF on a disconnected drive: the file is gone, Zotero's
      // full-text cache is not. Simulated on the cached attachment objects.
      const atts = (offline!.item.getAttachments() as number[]).map((id) => Zotero.Items.get(id))
        .filter((a: any) => a && (a.isPDFAttachment() || a.isSnapshotAttachment()));
      assertTrue(atts.length > 0, 'needs a PDF or snapshot attachment');
      try {
        for (const a of atts) a.fileExists = async () => false;
        await Zotero.DB.queryAsync(
          `DELETE FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ?
             AND chunk_index = (SELECT MAX(chunk_index) FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ?)`,
          [offline!.pk, modelId, offline!.pk, modelId]);
        const { summary } = await repair([offline!.item]);
        assertEq(summary.keptUnreachable, 1, 'kept as unreachable');
        assertEq(summary.repaired, 0, 'not rewritten from the cache');
        assertEq(await chunkCount(offline!.pk, modelId), offline!.count - 1, 'chunks untouched');
      } finally {
        for (const a of atts) delete a.fileExists;
      }
    }));

    results.push(await scenario('an auto-index batch that arrives during a run is indexed when it ends', async () => {
      assertTrue(!!deferred && !!plain, 'needs two more untouched items');
      const plugin = Zotero.ZotSeek;
      const hash = async () => String(await Zotero.DB.valueQueryAsync(
        `SELECT content_hash FROM ${DB}.item_models WHERE item_pk = ? AND model_id = ?`, [deferred!.pk, modelId]));
      await Zotero.DB.queryAsync(
        `UPDATE ${DB}.item_models SET content_hash = 'task-53-stale' WHERE item_pk = ? AND model_id = ?`,
        [deferred!.pk, modelId]);
      plugin.indexing = true;
      try {
        await plugin.indexItemsSilent([deferred!.item]);
      } finally {
        plugin.indexing = false;
      }
      assertEq(await hash(), 'task-53-stale', 'nothing indexed while the run holds the indexer');
      await plugin.runRepairWithProgress(modelId, [plain!.item]);
      for (let i = 0; i < 60 && (await hash()) === 'task-53-stale'; i++) await Zotero.Promise.delay(500);
      assertTrue((await hash()) !== 'task-53-stale', 'the deferred item was indexed after the run');
    }));
  } finally {
    // Safety net: put back anything a failed scenario left damaged.
    if (deferred) {
      const stale = await Zotero.DB.valueQueryAsync(
        `SELECT 1 FROM ${DB}.item_models WHERE item_pk = ? AND model_id = ? AND content_hash = 'task-53-stale'`,
        [deferred.pk, modelId]);
      if (stale) await repair([deferred.item]);
    }
    for (const c of [full, noted, offline].filter(Boolean) as Candidate[]) {
      const nulls = Number(await Zotero.DB.valueQueryAsync(
        `SELECT COUNT(*) FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ? AND text_source = 'note' AND note_key IS NULL`,
        [c.pk, modelId]));
      if ((await chunkCount(c.pk, modelId)) !== c.count || nulls > 0) {
        await repair([c.item]);
        results.push(await scenario(`restore item ${c.pk}`, async () => {
          assertEq(await chunkCount(c.pk, modelId), c.count, 'restored count');
        }));
      }
    }
  }
  return results;
});
