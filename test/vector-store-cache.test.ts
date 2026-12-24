/**
 * The index cache never expires, so a write that does not invalidate it would
 * leave searches wrong until Zotero restarts. These pin every write path, and
 * the paged read that fills the cache.
 */

import { openTestStore, DatabaseSync } from './helpers/sqlite-db';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PaperEmbedding, VectorStoreSQLite } from '../src/core/vector-store-sqlite';
import type { CachedEmbedding } from '../src/core/embedding-cache';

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

/** What getAllCached() did to a getAll() row before the load was paged. */
function normalizedAsBefore(e: PaperEmbedding): CachedEmbedding {
  const embedding = new Float32Array(e.embedding);
  let norm = 0;
  for (let i = 0; i < embedding.length; i++) norm += embedding[i] * embedding[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < embedding.length; i++) embedding[i] /= norm;
  }
  return {
    itemPk: e.itemPk!,
    libraryKey: e.libraryKey,
    itemKey: e.itemKey,
    itemId: e.itemId ?? -1,
    chunkIndex: e.chunkIndex,
    title: e.title,
    textSource: e.textSource,
    modelId: e.modelId,
    embedding,
    pageNumber: e.pageNumber,
    paragraphIndex: e.paragraphIndex,
    noteKey: e.noteKey,
  };
}

const plain = (row: CachedEmbedding) => Object.fromEntries(
  Object.entries({ ...row, embedding: Array.from(row.embedding) }).filter(([, v]) => v !== undefined),
);

// Two models' copies of one passage tie on (item_pk, chunk_index).
const inOrder = (rows: CachedEmbedding[]) => [...rows].sort((a, b) =>
  a.itemPk - b.itemPk || a.chunkIndex - b.chunkIndex || a.modelId.localeCompare(b.modelId));

/** Three pages of papers, and one of every kind of row the load has to cope with. */
async function pagedStore() {
  const opened = await openTestStore();
  const { store, db, zotero } = opened;
  const keys = Array.from({ length: 120 }, (_, n) => `P${String(n).padStart(7, '0')}`);
  await store.putBatch([
    ...keys.flatMap((key, n) => [
      paper(key, { embedding: [n + 1, 2, 3], abstract: 'An abstract', chunkText: 'A passage' }),
      paper(key, { chunkIndex: 1, embedding: [1, n, 0], textSource: 'methods', pageNumber: 2, paragraphIndex: 0 }),
    ]),
    paper(keys[0], { chunkIndex: 2, textSource: 'note', noteKey: 'NOTE0001' }),
    paper(keys[0], { modelId: 'model-b', embedding: [1, 2, 3, 4] }),
    paper('LEGACY01'),
    paper('BROKEN01'),
    paper('NOLOCAL1'),
    paper('ORPHAN01', { libraryKey: 'orphan' }),
  ]);
  const setEmbedding = (itemKey: string, stored: string) => db.prepare(
    `UPDATE zotseek.chunks SET embedding = ? WHERE item_pk = (SELECT item_pk FROM zotseek.items WHERE item_key = ?)`,
  ).all(stored, itemKey);
  setEmbedding('LEGACY01', '[3,4,0]');
  setEmbedding('BROKEN01', '%%%');
  [...keys, 'LEGACY01', 'BROKEN01'].forEach((key, n) => zotero.itemIds.set(`1/${key}`, n + 1));
  return opened;
}

/** The SQL of every read made from now on. */
function recordQueries(zotero: any): string[] {
  const seen: string[] = [];
  for (const method of ['queryAsync', 'columnQueryAsync', 'valueQueryAsync']) {
    const real = zotero.DB[method];
    zotero.DB[method] = (sql: string, ...rest: any[]) => {
      seen.push(sql);
      return real(sql, ...rest);
    };
  }
  return seen;
}

/** Every read fails until the returned function is called. */
function failQueries(zotero: any, message: string): () => void {
  const { queryAsync, columnQueryAsync, valueQueryAsync } = zotero.DB;
  const fail = async () => { throw new Error(message); };
  Object.assign(zotero.DB, { queryAsync: fail, columnQueryAsync: fail, valueQueryAsync: fail });
  return () => Object.assign(zotero.DB, { queryAsync, columnQueryAsync, valueQueryAsync });
}

test('the paged load gives what the full read gave', async () => {
  const { store } = await pagedStore();
  const before = (await store.getAll()).map(normalizedAsBefore);
  const after = await store.getAllCached();
  assert.equal(after.length, 245);
  assert.deepEqual(inOrder(after).map(plain), inOrder(before).map(plain));
});

test('the cache load reads neither passage text nor abstract', async () => {
  const { store, zotero } = await pagedStore();
  const seen = recordQueries(zotero);
  await store.getAllCached();
  assert.ok(seen.length > 0);
  assert.ok(seen.every((sql) => !/chunk_text|abstract/.test(sql)));
});

test('an index that cannot be read gives nothing now and is read again next time', async () => {
  const { store, zotero } = await filledStore();
  const restore = failQueries(zotero, 'no such table: zotseek.items');
  assert.deepEqual(await store.getAllCached(), []);
  restore();
  assert.ok((await store.getAllCached()).length > 0);
});

// Rows already read stay in memory until the collector runs, several times the size of the cache.
test('a long load has the garbage collected between pages', async () => {
  const { store } = await openTestStore();
  await store.putBatch(Array.from({ length: 801 }, (_, n) => paper(`G${String(n).padStart(7, '0')}`)));
  let collections = 0;
  (globalThis as any).Components = {
    utils: { schedulePreciseGC: (done: () => void) => { collections++; setImmediate(done); } },
  };
  try {
    assert.equal((await store.getAllCached()).length, 801);
  } finally {
    delete (globalThis as any).Components;
  }
  assert.equal(collections, 2); // 17 pages, one collection every 8
});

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

const NOMIC = 'nomic-embed-text-v1.5';
const BGE = 'bge-m3';

test('passage text comes from the active model, or from the one asked for', async () => {
  const { store, zotero } = await openTestStore();
  await store.putBatch([
    paper('AAAA1111', { modelId: NOMIC, chunkText: 'text A' }),
    paper('AAAA1111', { modelId: BGE, chunkText: 'text B' }),
  ]);
  const [{ itemPk }] = await store.getAllCached();
  const text = async (modelId?: string) =>
    (await store.getChunkTexts([{ itemPk, chunkIndex: 0 }], modelId)).get(`${itemPk}:0`);

  for (const [active, expected, other, otherText] of [[NOMIC, 'text A', BGE, 'text B'], [BGE, 'text B', NOMIC, 'text A']]) {
    zotero.Prefs.set('zotseek.embeddingModel', active);
    assert.equal(await text(), expected);
    assert.equal(await text(other), otherText);
  }
});

test('there are paper passages only once the model has one that is neither a note nor an orphan', async () => {
  const { store, zotero } = await openTestStore();
  zotero.Prefs.set('zotseek.embeddingModel', NOMIC);
  assert.equal(await store.hasPaperPassages(), false);

  await store.put(paper('NOTES001', { modelId: NOMIC, textSource: 'note', noteKey: 'NOTE0001' }));
  assert.equal(await store.hasPaperPassages(), false);

  await store.put(paper('ORPHAN01', { modelId: NOMIC, libraryKey: 'orphan', textSource: 'content' }));
  assert.equal(await store.hasPaperPassages(), false);

  await store.put(paper('AAAA1111', { modelId: NOMIC, textSource: 'content' }));
  assert.equal(await store.hasPaperPassages(), true);
  assert.equal(await store.hasPaperPassages(BGE), false);
  zotero.Prefs.set('zotseek.embeddingModel', BGE);
  assert.equal(await store.hasPaperPassages(), false);
  assert.equal(await store.hasPaperPassages(NOMIC), true);
});
