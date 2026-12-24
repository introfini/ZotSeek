/**
 * A search can restrict which passages compete. The restriction has to act
 * before the best passage of each paper is chosen: filtering the results
 * instead would drop a paper whose excluded passage matched best, or judge it
 * by that passage.
 */

import './helpers/zotero-stub'; // must come first
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SearchEngine } from '../src/core/search-engine';
import { getActiveModelId } from '../src/core/model-registry';
import { isSearchInProgress } from '../src/core/search-activity';

/** A unit vector whose similarity to the query [1, 0] is `score`. */
const scoring = (score: number) => new Float32Array([score, Math.sqrt(1 - score * score)]);

function row(itemPk: number, textSource: string, embedding: Float32Array, chunkIndex = 0, modelId = getActiveModelId()) {
  return { itemPk, itemId: itemPk * 10, libraryKey: 'user', itemKey: `KEY${itemPk}`, title: `Paper ${itemPk}`, chunkIndex, textSource, modelId, embedding };
}

const rows = [
  row(1, 'note', scoring(0.99), 0),
  row(1, 'content', scoring(0.8), 1),
  row(2, 'content', scoring(0.9)),
  row(3, 'note', scoring(0.95)),
  row(4, 'content', scoring(1), 0, 'some-other-model'),
  // A stored vector that could not be read.
  row(5, 'content', new Float32Array(0)),
];

const pipeline = { isReady: () => true, embedQuery: async () => ({ embedding: [1, 0] }) };
const engine = new SearchEngine(pipeline as any);
(engine as any).store = { isReady: () => true, getAllCached: async () => rows };

const notNotes = (c: { textSource: string }) => c.textSource !== 'note';
const summary = (r: Array<{ itemPk: number; textSource: string; similarity: number }>) =>
  r.map((x) => [x.itemPk, x.textSource, +x.similarity.toFixed(2)]);

test('a paper whose note matches best is judged by its own text', async () => {
  const r = await engine.search('q', { minSimilarity: 0, candidateFilter: notNotes });
  assert.deepEqual(summary(r), [[2, 'content', 0.9], [1, 'content', 0.8]]);
});

test('without the option nothing changes', async () => {
  const r = await engine.search('q', { minSimilarity: 0 });
  assert.deepEqual(r.map((x) => x.itemPk), [1, 3, 2]);
});

test('the filter also applies when every passage is returned', async () => {
  const r = await engine.search('q', { minSimilarity: 0, returnAllChunks: true, candidateFilter: notNotes });
  assert.deepEqual(summary(r), [[2, 'content', 0.9], [1, 'content', 0.8]]);
});

test('best score and paper count use the same candidates', async () => {
  assert.equal(+(await engine.bestSimilarity('q', notNotes))!.toFixed(2), 0.9);
  assert.equal(await engine.countPapers(notNotes), 2);
  assert.equal(await engine.bestSimilarity('q', () => false), null);
  assert.equal(await engine.countPapers(() => false), 0);
});

test('without a filter they cover every readable passage of the active model', async () => {
  assert.equal(+(await engine.bestSimilarity('q'))!.toFixed(2), 0.99);
  assert.equal(await engine.countPapers(), 3);
});

test('an unreadable vector is neither a score nor a paper', async () => {
  const onlyUnreadable = (c: { itemPk: number }) => c.itemPk === 5;
  assert.equal(await engine.bestSimilarity('q', onlyUnreadable), null);
  assert.equal(await engine.countPapers(onlyUnreadable), 0);
});

test('compaction is held off while the best score is computed', async () => {
  let held = false;
  await engine.bestSimilarity('q', () => (held = isSearchInProgress()));
  assert.equal(held, true);
  assert.equal(isSearchInProgress(), false);
});
