/**
 * The observer that keeps the index, and the copy of it that search reads, in
 * step with what the library no longer holds.
 */

import { openTestStore } from './helpers/sqlite-db'; // must come first
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PaperEmbedding } from '../src/core/vector-store-sqlite';

const GROUP_ID = 777;
const GROUP_LIBRARY_ID = 3;

function paper(libraryKey: string, itemKey: string): PaperEmbedding {
  return {
    libraryKey,
    itemKey,
    chunkIndex: 0,
    title: `Paper ${itemKey}`,
    textSource: 'abstract',
    embedding: [1, 0, 0],
    modelId: 'model-a',
    indexedAt: '2026-01-01T00:00:00.000Z',
    contentHash: 'hash',
  };
}

/** The plugin's cleanup observer over a store with one paper of a joined group. */
async function observed() {
  const { store, secondStore, db, zotero } = await openTestStore();
  const groups = new Map([[GROUP_ID, { libraryID: GROUP_LIBRARY_ID }]]);
  zotero.Groups = { get: (id: number) => groups.get(id) || false };
  zotero.itemIds.set(`${GROUP_LIBRARY_ID}/GGGG1111`, 42);
  await store.put(paper(`group:${GROUP_ID}`, 'GGGG1111'));

  let observer: any;
  let watched: string[] = [];
  zotero.Notifier = {
    registerObserver: (ref: any, types: string[]) => { observer = ref; watched = types; return 'id'; },
  };
  // The module attaches the plugin to Zotero when it is first evaluated
  require('../src/index');
  const addon = zotero.ZotSeek;
  addon.vectorStore = store;
  addon.registerCleanupObserver();

  const rows = () => db.prepare('SELECT item_pk FROM zotseek.chunks').all().length;
  return {
    /** As Notifier does: only the types an observer asked for reach it. */
    notify: async (event: string, type: string, ids: number[], extraData: any = {}) => {
      if (watched.includes(type)) await observer.notify(event, type, ids, extraData);
    },
    leaveGroup: () => {
      groups.delete(GROUP_ID);
      zotero.itemIds.clear();
    },
    reader: secondStore(),
    rows,
  };
}

test('leaving a group drops its local ids from the cache and keeps its passages', async () => {
  const { notify, leaveGroup, reader, rows } = await observed();
  assert.deepEqual((await reader.getAllCached()).map((r) => r.itemId), [42]);

  leaveGroup();
  // What Zotero.Group#_finalizeErase queues, with no item events
  await notify('delete', 'group', [GROUP_ID], { [GROUP_ID]: { libraryID: GROUP_LIBRARY_ID } });

  assert.deepEqual((await reader.getAllCached()).map((r) => r.itemId), [-1]);
  assert.equal(rows(), 1);
});
