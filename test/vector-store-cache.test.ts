/**
 * The index cache never expires, so a write that does not invalidate it would
 * leave searches wrong until Zotero restarts. These pin every write path.
 */

import { openTestStore, DatabaseSync } from './helpers/sqlite-db';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PaperEmbedding, VectorStoreSQLite } from '../src/core/vector-store-sqlite';

function paper(itemKey: string, overrides: Partial<PaperEmbedding> = {}): PaperEmbedding {
  return {
    libraryKey: 'user',
    itemKey,
    chunkIndex: 0,
    title: `Paper ${itemKey}`,
    textSource: 'abstract',
    embedding: [1, 0, 0],
    modelId: 'model-a',
    indexedAt: '2026-01-01T00:00:00.000Z',
    contentHash: 'hash',
    ...overrides,
  };
}

/** Two papers, one of them with two chunks and a second model: something for every delete to remove. */
async function filledStore() {
  const opened = await openTestStore();
  await opened.store.putBatch([
    paper('AAAA1111'),
    paper('AAAA1111', { chunkIndex: 1 }),
    paper('AAAA1111', { modelId: 'model-b' }),
    paper('CCCC3333'),
  ]);
  return opened;
}

const byIdentity = (rows: Array<{ itemPk: number; chunkIndex: number; modelId: string }>) =>
  rows.map((r) => `${r.itemPk}/${r.chunkIndex}/${r.modelId}`).sort();

function stored(db: DatabaseSync) {
  return byIdentity(db.prepare(
    `SELECT c.item_pk AS itemPk, c.chunk_index AS chunkIndex, c.model_id AS modelId
     FROM zotseek.chunks c INNER JOIN zotseek.items i ON c.item_pk = i.item_pk`,
  ).all() as any);
}

const writes: Record<string, (store: VectorStoreSQLite) => Promise<unknown>> = {
  put: (s) => s.put(paper('BBBB2222')),
  putBatch: (s) => s.putBatch([paper('BBBB2222')]),
  deleteItem: (s) => s.deleteItem('user', 'AAAA1111'),
  deleteChunksForItem: (s) => s.deleteChunksForItem('user', 'AAAA1111', 'model-a'),
  clear: (s) => s.clear(),
  deleteModelEmbeddings: (s) => s.deleteModelEmbeddings('model-a'),
};

for (const [name, write] of Object.entries(writes)) {
  test(`${name} is visible to the next cached read`, async () => {
    const { store, db } = await filledStore();
    const before = byIdentity(await store.getAllCached());
    assert.deepEqual(before, stored(db));

    await write(store);

    assert.notDeepEqual(stored(db), before);
    assert.deepEqual(byIdentity(await store.getAllCached()), stored(db));
  });
}

// The dialogs are separate bundles: what they read is written by the plugin's own store.
const elsewhereWrites: Record<string, (store: VectorStoreSQLite) => Promise<unknown>> = {
  'a delete': (s) => s.deleteItem('user', 'AAAA1111'),
  'an add': (s) => s.put(paper('BBBB2222')),
  // clear() restarts item_pk, so a stale row would point at another paper's passage.
  'a clear and rebuild': async (s) => { await s.clear(); await s.putBatch([paper('DDDD4444')]); },
};

for (const [name, write] of Object.entries(elsewhereWrites)) {
  test(`${name} through one store is seen by another`, async () => {
    const { store, secondStore, db } = await filledStore();
    const reader = secondStore();
    const identities = async () => (await reader.getAllCached()).map((r) => `${r.itemKey}/${r.chunkIndex}/${r.modelId}`).sort();
    const before = await identities();

    await write(store);

    assert.notDeepEqual(await identities(), before);
    assert.deepEqual(byIdentity(await reader.getAllCached()), stored(db));
  });
}

// Zotero's queryAsync does not wait for an open transaction, so a load can read
// deletions that are then rolled back.
for (const name of ['deleteItem', 'deleteChunksForItem', 'clear', 'deleteModelEmbeddings']) {
  test(`a load that overlaps a ${name} which rolls back is not kept`, async () => {
    const { store, db, zotero } = await filledStore();
    const before = stored(db);
    const query = zotero.DB.queryAsync;
    let during: string[] = [];
    zotero.DB.queryAsync = async (sql: string, ...rest: any[]) => {
      if (/DELETE FROM zotseek\.item_models/.test(sql)) {
        during = byIdentity(await store.getAllCached());
        throw new Error('locked');
      }
      return query(sql, ...rest);
    };
    await assert.rejects(writes[name](store), /locked/);
    zotero.DB.queryAsync = query;

    assert.notDeepEqual(during, before);
    assert.deepEqual(stored(db), before);
    assert.deepEqual(byIdentity(await store.getAllCached()), before);
  });
}

test('put invalidates even when the chunk insert fails', async () => {
  const { store, zotero } = await filledStore();
  await store.getAllCached();
  const query = zotero.DB.queryAsync;
  zotero.DB.queryAsync = async (sql: string, ...rest: any[]) => {
    if (/INTO zotseek\.chunks/.test(sql)) throw new Error('locked');
    return query(sql, ...rest);
  };
  await assert.rejects(store.put(paper('AAAA1111', { title: 'Renamed' })), /locked/);
  zotero.DB.queryAsync = query;
  assert.ok((await store.getAllCached()).some((r) => r.title === 'Renamed'));
});

test('putBatch invalidates even when its closing count fails', async () => {
  const { store, zotero } = await filledStore();
  await store.getAllCached();
  const query = zotero.DB.queryAsync;
  zotero.DB.queryAsync = async (sql: string, ...rest: any[]) => {
    if (/COUNT\(\*\) as count/.test(sql)) throw new Error('locked');
    return query(sql, ...rest);
  };
  await store.putBatch([paper('BBBB2222')]).catch(() => {});
  zotero.DB.queryAsync = query;
  assert.ok((await store.getAllCached()).some((r) => r.itemKey === 'BBBB2222'));
});

test('a paper that appears in the library gets its local id without a reload', async () => {
  const { store, zotero } = await filledStore();
  assert.ok((await store.getAllCached()).every((r) => r.itemId === -1));
  zotero.itemIds.set('1/AAAA1111', 42);
  const rows = await store.getAllCached();
  assert.ok(rows.filter((r) => r.itemKey === 'AAAA1111').every((r) => r.itemId === 42));
  assert.ok(rows.filter((r) => r.itemKey === 'CCCC3333').every((r) => r.itemId === -1));
});

test('losing the connection, closing and deleting the file invalidate', async () => {
  for (const act of [(s: any) => s.reattachAfterConnectionLoss(), (s: any) => s.close(), (s: any) => s.deleteDatabase()]) {
    const { store } = await openTestStore();
    Object.assign(store as any, { attachDatabase: async () => {}, detachDatabase: async () => {}, getDbPath: () => '/nowhere' });
    let calls = 0;
    const real = store.invalidateCache.bind(store);
    store.invalidateCache = () => { calls++; real(); };
    await act(store);
    assert.ok(calls > 0);
  }
});

test('every method that writes chunks or items invalidates the cache', () => {
  const src = path.resolve(__dirname, '..', 'src');
  const storeFile = path.join(src, 'core', 'vector-store-sqlite.ts');
  // Runs to the end of the SQL literal, so an exception can be judged on the whole statement.
  const writesIndex = /(INSERT|UPDATE|DELETE|REPLACE)\b[^;`]*(\$\{\w+\}|zotseek)\.(chunks|items)\b[^;`]*/g;

  // Comments go first: one that mentions invalidateCache() must not count.
  const code = fs.readFileSync(storeFile, 'utf8')
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const starts = [...code.matchAll(/^  (?:(?:private|protected|public|static|async) +)*(\w+)\(/gm)];
  const methods = starts.map((m, i) => ({
    name: m[1],
    body: code.slice(m.index, starts[i + 1]?.index),
  }));
  methods.push({ name: '(before the first method)', body: code.slice(0, starts[0].index) });

  const writers = methods.filter((m) => m.body.match(writesIndex));
  for (const name of Object.keys(writes)) {
    assert.ok(writers.some((m) => m.name === name), `the scan no longer sees ${name} writing`);
  }

  const allowed = new Set([
    'getOrCreateItemPk', // only put() and putBatch() call it, and they invalidate
    'migrateToV6',       // runs in init(), before the first load
    'migrateToV8',       // runs in init(), before the first load
  ]);
  const silent = writers
    .filter((m) => !allowed.has(m.name) && !/\b(invalidateCache|invalidatingTransaction)\(/.test(m.body))
    .map((m) => m.name);
  assert.deepEqual(silent, [], 'these write to the index and leave the cache stale');

  // The store's cache cannot see writes made elsewhere. src/dev/ only runs with devMode on.
  const elsewhere: string[] = [];
  for (const file of fs.readdirSync(src, { recursive: true }) as string[]) {
    const full = path.join(src, file);
    if (!file.endsWith('.ts') || full === storeFile || file.split(path.sep)[0] === 'dev') continue;
    for (const [statement] of fs.readFileSync(full, 'utf8').matchAll(writesIndex)) {
      // Orphan rows never enter the cache, so purging them cannot make it stale.
      const orphanPurge = full === path.join(src, 'ui', 'preferences.ts') && statement.includes("library_key = 'orphan'");
      if (!orphanPurge) elsewhere.push(`${file}: ${statement}`);
    }
  }
  assert.deepEqual(elsewhere, [], 'only the vector store may write to the index');
});
