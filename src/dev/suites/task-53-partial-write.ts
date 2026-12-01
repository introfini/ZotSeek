/**
 * Self-test suite for #53: an item with a failed chunk is never recorded as
 * indexed. Drives the real auto-index path (indexItemsSilent) on one real item
 * with a stubbed embedding call, then re-indexes it for real to restore it.
 *
 * The candidate is an item whose fresh extraction under the current prefs
 * matches what is stored, so the restoring run rewrites exactly what was there.
 */

import { selfTest, scenario, assertEq, assertTrue, Scenario } from '../self-test';
import { getActiveModelId } from '../../core/model-registry';
import { embeddingPipeline } from '../../core/embedding-pipeline';
import { textExtractor } from '../../core/text-extractor';
import { localItemIDFromIdentity } from '../../core/identity-resolver';
import { getIndexingMode } from '../../utils/chunker';

declare const Zotero: any;

const DB = 'zotseek';
const MARK = ' [task-53]';

async function findCandidate(modelId: string): Promise<{ item: any; pk: number; hash: string; count: number } | null> {
  const sql = (col: string) =>
    `SELECT ${col} FROM ${DB}.items i JOIN ${DB}.item_models im ON im.item_pk = i.item_pk
      WHERE im.model_id = ? AND i.library_key != 'orphan'
        AND (SELECT COUNT(*) FROM ${DB}.chunks c WHERE c.item_pk = i.item_pk AND c.model_id = ?) BETWEEN 3 AND 25
      ORDER BY i.item_pk DESC LIMIT 40`;
  const [pks, libs, keys, hashes] = await Promise.all(
    ['i.item_pk', 'i.library_key', 'i.item_key', 'im.content_hash'].map((c) =>
      Zotero.DB.columnQueryAsync(sql(c), [modelId, modelId]).then((r: any) => r || []))
  );
  const mode = getIndexingMode(Zotero);
  for (let i = 0; i < pks.length; i++) {
    const id = localItemIDFromIdentity({ libraryKey: libs[i], itemKey: keys[i] });
    const item = id != null ? Zotero.Items.get(id) : null;
    if (!item || item.deleted) continue;
    const fresh = await textExtractor.extractChunksFromItem(item, mode);
    const count = Number(await Zotero.DB.valueQueryAsync(
      `SELECT COUNT(*) FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ?`, [pks[i], modelId]));
    if (fresh && fresh.contentHash === String(hashes[i]) && fresh.chunks.length === count) {
      return { item, pk: Number(pks[i]), hash: String(hashes[i]), count };
    }
  }
  return null;
}

async function state(pk: number, modelId: string) {
  const [count, marked, hash, indexedAt] = await Promise.all([
    Zotero.DB.valueQueryAsync(`SELECT COUNT(*) FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ?`, [pk, modelId]),
    Zotero.DB.valueQueryAsync(
      `SELECT COUNT(*) FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ? AND chunk_text LIKE ?`, [pk, modelId, `%${MARK}`]),
    Zotero.DB.valueQueryAsync(`SELECT content_hash FROM ${DB}.item_models WHERE item_pk = ? AND model_id = ?`, [pk, modelId]),
    Zotero.DB.valueQueryAsync(`SELECT indexed_at FROM ${DB}.item_models WHERE item_pk = ? AND model_id = ?`, [pk, modelId]),
  ]);
  return { count: Number(count), marked: Number(marked), hash: hash ? String(hash) : null, indexedAt: indexedAt ? String(indexedAt) : null };
}

/** Make the item's last chunk differ from extraction, so it must be embedded again. */
async function markLastChunk(pk: number, modelId: string): Promise<void> {
  await Zotero.DB.queryAsync(
    `UPDATE ${DB}.chunks SET chunk_text = chunk_text || ?
      WHERE item_pk = ? AND model_id = ?
        AND chunk_index = (SELECT MAX(chunk_index) FROM ${DB}.chunks WHERE item_pk = ? AND model_id = ?)`,
    [MARK, pk, modelId, pk, modelId]);
}

async function withFailingEmbed<T>(fn: () => Promise<T>): Promise<{ result: T; calls: number }> {
  const original = embeddingPipeline.embed;
  let calls = 0;
  (embeddingPipeline as any).embed = async () => {
    calls++;
    throw new Error('task-53 stub: embedding refused');
  };
  try {
    return { result: await fn(), calls };
  } finally {
    (embeddingPipeline as any).embed = original;
  }
}

selfTest.register('task-53-partial-write', async () => {
  const modelId = getActiveModelId();
  const plugin = Zotero.ZotSeek;
  const results: Scenario[] = [];

  if (embeddingPipeline.isServerBacked()) {
    return [await scenario('needs the in-process runtime', async () => {
      throw new Error('active model is server-backed; the stub covers embed() only');
    })];
  }
  const c = await findCandidate(modelId);
  if (!c) {
    return [await scenario('needs an item whose fresh extraction matches the store', async () => {
      throw new Error('no candidate among the 40 most recent items with 3 to 25 chunks');
    })];
  }
  const original = await state(c.pk, modelId);

  try {
    results.push(await scenario('an already-indexed item with a failed chunk keeps its old chunks and row', async () => {
      await markLastChunk(c.pk, modelId);
      await Zotero.DB.queryAsync(
        `UPDATE ${DB}.item_models SET content_hash = 'task-53-stale' WHERE item_pk = ? AND model_id = ?`, [c.pk, modelId]);
      const { calls } = await withFailingEmbed(() => plugin.indexItemsSilent([c.item]));
      assertTrue(calls > 0, 'the run must have tried to embed the changed chunk');
      const s = await state(c.pk, modelId);
      assertEq(s.count, original.count, 'chunk count');
      assertEq(s.marked, 1, 'the old (marked) chunk is still there');
      assertEq(s.hash, 'task-53-stale', 'item_models row not rewritten');
      assertEq(s.indexedAt, original.indexedAt, 'indexed_at not bumped');
    }));

    results.push(await scenario('a clean re-run rewrites it', async () => {
      await plugin.indexItemsSilent([c.item]);
      const s = await state(c.pk, modelId);
      assertEq(s.hash, c.hash, 'hash back to the extraction hash');
      assertEq(s.count, c.count, 'chunk count');
      assertEq(s.marked, 0, 'marked chunk replaced');
    }));

    results.push(await scenario('a first-time item with a failed chunk gets its good chunks and no row', async () => {
      await markLastChunk(c.pk, modelId);
      await Zotero.DB.queryAsync(`DELETE FROM ${DB}.item_models WHERE item_pk = ? AND model_id = ?`, [c.pk, modelId]);
      const { calls } = await withFailingEmbed(() => plugin.indexItemsSilent([c.item]));
      assertTrue(calls > 0, 'the run must have tried to embed the changed chunk');
      const s = await state(c.pk, modelId);
      assertEq(s.count, c.count - 1, 'every chunk but the failed one');
      assertEq(s.marked, 0, 'the stale chunk was replaced, not left behind');
      assertEq(s.hash, null, 'no item_models row, so the item counts as not indexed');
    }));

    results.push(await scenario('the next run retries it and records it', async () => {
      await plugin.indexItemsSilent([c.item]);
      const s = await state(c.pk, modelId);
      assertEq(s.hash, c.hash, 'row written with the extraction hash');
      assertEq(s.count, c.count, 'chunk count');
    }));
  } finally {
    // Safety net when a scenario failed half-way: one more clean run.
    const s = await state(c.pk, modelId);
    if (s.hash !== c.hash || s.count !== c.count || s.marked > 0) {
      await plugin.indexItemsSilent([c.item]);
      const after = await state(c.pk, modelId);
      results.push(await scenario('restore the test item', async () => {
        assertEq(after.hash, c.hash, 'restored hash');
        assertEq(after.count, c.count, 'restored count');
      }));
    }
  }
  return results;
});
