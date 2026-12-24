import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EmbeddingCache, CachedEmbedding } from '../src/core/embedding-cache';

function row(pk: number, itemId: number = pk): CachedEmbedding {
  return {
    itemPk: pk,
    libraryKey: 'user',
    itemKey: `ITEM${pk}`,
    itemId,
    chunkIndex: 0,
    title: `Paper ${pk}`,
    textSource: 'abstract',
    modelId: 'model',
    embedding: new Float32Array([1, 0]),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

test('a loaded cache is kept however long it sits idle', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  let loads = 0;
  const cache = new EmbeddingCache(async () => { loads++; return [row(1)]; }, () => {});
  await cache.get();
  t.mock.timers.tick(60 * 60 * 1000);
  await cache.get();
  assert.equal(loads, 1);
});

test('two callers share one load', async () => {
  let loads = 0;
  const d = deferred<CachedEmbedding[]>();
  const cache = new EmbeddingCache(() => { loads++; return d.promise; }, () => {});
  const both = Promise.all([cache.get(), cache.get()]);
  d.resolve([row(1)]);
  await both;
  assert.equal(loads, 1);
});

test('a load overtaken by a write answers its caller once and is not kept', async () => {
  const ds = [deferred<CachedEmbedding[]>(), deferred<CachedEmbedding[]>()];
  let loads = 0;
  const cache = new EmbeddingCache(() => ds[loads++].promise, () => {});
  const early = cache.get();
  cache.invalidate();
  const late = cache.get();                       // must not join the overtaken load
  ds[0].resolve([row(1)]);
  ds[1].resolve([row(1), row(2)]);
  assert.equal((await early).length, 1);
  assert.equal((await late).length, 2);
  assert.equal((await cache.get()).length, 2);
  assert.equal(loads, 2);
});

test('a failed load is not kept', async () => {
  let loads = 0;
  const cache = new EmbeddingCache(async () => {
    if (++loads === 1) throw new Error('locked');
    return [row(1)];
  }, () => {});
  await assert.rejects(cache.get(), /locked/);
  assert.equal((await cache.get()).length, 1);
});

test('only papers without a local id are looked up again', async () => {
  const asked: number[][] = [];
  const cache = new EmbeddingCache(async () => [row(1, 11), row(2, -1)], (rows) => {
    asked.push(rows.map((r) => r.itemPk));
    if (asked.length === 2) rows[0].itemId = 22;
  });
  await cache.get();
  await cache.get();
  assert.equal((await cache.get())[1].itemId, 22);
  assert.deepEqual(asked, [[2], [2]]);
});

test('a write seen by one cache makes another on the same holder load again', async () => {
  const generation = { value: 0 };
  let loads = 0;
  const load = async () => { loads++; return [row(loads)]; };
  const writer = new EmbeddingCache(load, () => {}, generation);
  const reader = new EmbeddingCache(load, () => {}, generation);
  await reader.get();
  writer.invalidate();
  assert.equal((await reader.get())[0].itemPk, 2);
  await reader.get();
  assert.equal(loads, 2);
});

test('a load is overtaken by a write through another cache on the same holder', async () => {
  const generation = { value: 0 };
  const ds = [deferred<CachedEmbedding[]>(), deferred<CachedEmbedding[]>()];
  let loads = 0;
  const writer = new EmbeddingCache(async () => [], () => {}, generation);
  const reader = new EmbeddingCache(() => ds[loads++].promise, () => {}, generation);
  const early = reader.get();
  writer.invalidate();
  const late = reader.get();
  ds[0].resolve([row(1)]);
  ds[1].resolve([row(1), row(2)]);
  assert.equal((await early).length, 1);
  assert.equal((await late).length, 2);
  assert.equal((await reader.get()).length, 2);
  assert.equal(loads, 2);
});
