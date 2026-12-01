/**
 * Self-test suite for #53 / the repair pass: the store reads that profile an
 * item's stored chunks, and putBatch's skipItemModelsFor option.
 *
 * Reads real rows; writes only under a synthetic identity that is deleted in a
 * finally block.
 */

import { selfTest, scenario, assertEq, assertTrue } from '../self-test';
import { vectorStoreSQLite, VectorStoreSQLite, PaperEmbedding } from '../../core/vector-store-sqlite';
import { getActiveModelId } from '../../core/model-registry';

declare const Zotero: any;

const DB = 'zotseek';
const SYNTH = { libraryKey: 'user', itemKey: 'ZZT53TST' };

function synthChunk(modelId: string, index: number): PaperEmbedding {
  return {
    ...SYNTH,
    chunkIndex: index,
    title: 'ZotSeek self-test #53',
    chunkText: `synthetic chunk ${index}`,
    textSource: index === 0 ? 'summary' : 'content',
    embedding: [0.1, 0.2, 0.3, 0.4],
    modelId,
    indexedAt: new Date().toISOString(),
    contentHash: 'task-53-store',
  };
}

selfTest.register('task-53-store', async () => {
  const modelId = getActiveModelId();
  const row = await Zotero.DB.valueQueryAsync(
    `SELECT i.library_key || '|' || i.item_key
       FROM ${DB}.items i JOIN ${DB}.item_models im ON im.item_pk = i.item_pk
      WHERE im.model_id = ?
        AND EXISTS (SELECT 1 FROM ${DB}.chunks c WHERE c.item_pk = i.item_pk AND c.model_id = ? AND c.text_source = 'note')
      LIMIT 1`,
    [modelId, modelId]
  );
  const [libraryKey, itemKey] = row ? String(row).split('|') : ['', ''];

  const results = [
    await scenario('getItemChunkProfile matches direct counts on a real item', async () => {
      assertTrue(!!row, 'needs an indexed item with note chunks under the active model');
      const p = await vectorStoreSQLite.getItemChunkProfile(libraryKey, itemKey, modelId);
      assertTrue(!!p, 'profile should exist for an indexed item');
      const where = `FROM ${DB}.chunks c JOIN ${DB}.items i ON i.item_pk = c.item_pk
                     WHERE i.library_key = ? AND i.item_key = ? AND c.model_id = ?`;
      const args = [libraryKey, itemKey, modelId];
      const total = Number(await Zotero.DB.valueQueryAsync(`SELECT COUNT(*) ${where}`, args));
      const notes = Number(await Zotero.DB.valueQueryAsync(`SELECT COUNT(*) ${where} AND c.text_source = 'note'`, args));
      const nullKeys = Number(await Zotero.DB.valueQueryAsync(
        `SELECT COUNT(*) ${where} AND c.text_source = 'note' AND c.note_key IS NULL`, args));
      const hash = await Zotero.DB.valueQueryAsync(
        `SELECT im.content_hash FROM ${DB}.item_models im JOIN ${DB}.items i ON i.item_pk = im.item_pk
          WHERE i.library_key = ? AND i.item_key = ? AND im.model_id = ?`, args);
      assertEq(p!.chunkCount, total, 'chunkCount');
      assertEq(p!.sourceCounts.note || 0, notes, 'note count');
      const sum = Object.values(p!.sourceCounts).reduce((a, b) => a + b, 0);
      assertEq(sum, total, 'sourceCounts should add up to chunkCount');
      assertEq(p!.nullNoteKeyCount, nullKeys, 'nullNoteKeyCount');
      assertEq(p!.contentHash, hash ? String(hash) : null, 'contentHash');
    }),
    await scenario('getItemChunkProfile is null without an item_models row', async () => {
      const p = await vectorStoreSQLite.getItemChunkProfile(SYNTH.libraryKey, SYNTH.itemKey, modelId);
      assertEq(p, null, 'unknown identity');
      if (row) {
        const other = await vectorStoreSQLite.getItemChunkProfile(libraryKey, itemKey, 'no-such-model');
        assertEq(other, null, 'unknown model');
      }
    }),
    await scenario('countIndexedItems and listIndexedIdentities agree with item_models', async () => {
      const direct = Number(await Zotero.DB.valueQueryAsync(
        `SELECT COUNT(*) FROM ${DB}.item_models im JOIN ${DB}.items i ON i.item_pk = im.item_pk
          WHERE im.model_id = ? AND i.library_key != 'orphan'`, [modelId]));
      assertEq(await vectorStoreSQLite.countIndexedItems(modelId), direct, 'countIndexedItems');
      const list = await vectorStoreSQLite.listIndexedIdentities(modelId);
      assertEq(list.length, direct, 'listIndexedIdentities length');
      assertTrue(list.every((x) => !!x.libraryKey && !!x.itemKey), 'every identity has both keys');
      const withDocs = Number(await Zotero.DB.valueQueryAsync(
        `SELECT COUNT(*) FROM ${DB}.item_models im JOIN ${DB}.items i ON i.item_pk = im.item_pk
          WHERE im.model_id = ? AND i.library_key != 'orphan'
            AND EXISTS (SELECT 1 FROM ${DB}.chunks c WHERE c.item_pk = im.item_pk AND c.model_id = im.model_id
                        AND c.text_source IN ('content', 'methods', 'findings', 'fulltext'))`, [modelId]));
      assertEq(await vectorStoreSQLite.countIndexedItemsWithDocumentText(modelId), withDocs, 'countIndexedItemsWithDocumentText');
    }),
  ];

  results.push(await scenario('concurrent init calls share one attempt', async () => {
    // Startup work and the lazy item-column init can both call init(); before
    // the guard the second ATTACH failed with "database zotseek is already in
    // use". A fresh instance with attachDatabase stubbed to fail fast touches
    // no database and registers no hook.
    const store: any = new VectorStoreSQLite();
    let attaches = 0;
    store.attachDatabase = async () => {
      attaches++;
      await Zotero.Promise.delay(50);
      throw new Error('task-53 stop');
    };
    const settled = await Promise.allSettled([store.init(), store.init()]);
    assertEq(attaches, 1, 'one attach for two concurrent callers');
    assertTrue(settled.every((r) => r.status === 'rejected'), 'both callers see the failure');
    await store.init().catch(() => undefined);
    assertEq(attaches, 2, 'a failed attempt is not cached: a later call retries');
  }));

  try {
    results.push(await scenario('putBatch skipItemModelsFor writes chunks and no item_models row', async () => {
      const key = `${SYNTH.libraryKey}|${SYNTH.itemKey}`;
      await vectorStoreSQLite.putBatch([synthChunk(modelId, 0), synthChunk(modelId, 1)], {
        replaceItems: true,
        skipItemModelsFor: new Set([key]),
      });
      const chunks = Number(await Zotero.DB.valueQueryAsync(
        `SELECT COUNT(*) FROM ${DB}.chunks c JOIN ${DB}.items i ON i.item_pk = c.item_pk
          WHERE i.library_key = ? AND i.item_key = ? AND c.model_id = ?`,
        [SYNTH.libraryKey, SYNTH.itemKey, modelId]));
      assertEq(chunks, 2, 'chunks written');
      assertEq(await vectorStoreSQLite.isIndexedByIdentity(SYNTH.libraryKey, SYNTH.itemKey), false,
        'no item_models row means not indexed');

      await vectorStoreSQLite.putBatch([synthChunk(modelId, 0)], {
        replaceItems: true,
        skipItemModelsFor: new Set([key]),
      });
      const after = Number(await Zotero.DB.valueQueryAsync(
        `SELECT COUNT(*) FROM ${DB}.chunks c JOIN ${DB}.items i ON i.item_pk = c.item_pk
          WHERE i.library_key = ? AND i.item_key = ? AND c.model_id = ?`,
        [SYNTH.libraryKey, SYNTH.itemKey, modelId]));
      assertEq(after, 1, 'replaceItems leaves no stale chunk rows');
    }));
  } finally {
    await vectorStoreSQLite.deleteItem(SYNTH.libraryKey, SYNTH.itemKey);
  }

  return results;
});
