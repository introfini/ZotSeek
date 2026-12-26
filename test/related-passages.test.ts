/**
 * From a sentence to the passages shown for it: what is searched, above which
 * score, and how the hits are reordered by the words they share with it.
 */

import { installZoteroStub } from './helpers/zotero-stub'; // must come first
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRelatedPassages, reorderBySharedWords, RelatedPassage } from '../src/core/related-passages';
import type { CandidateFilter, SearchOptions, SearchResult } from '../src/core/search-engine';

const passage = (title: string, text: string, score: number): RelatedPassage =>
  ({ itemPk: title.charCodeAt(0), itemId: title.charCodeAt(0), title, text, score });

test('shared words lift a passage, rare ones more', () => {
  const p = [passage('A', 'models of language', 0.80), passage('B', 'hallucination in language models', 0.785), passage('C', 'language and models', 0.79)];
  assert.equal(reorderBySharedWords('retrieval reduces hallucination in language models', p, 0.1)[0].title, 'B');
});

test('word endings do not matter', () => {
  const p = [passage('A', 'nothing shared', 0.80), passage('B', 'automated decisions', 0.79)];
  assert.equal(reorderBySharedWords('how a decision is automated today', p, 0.1)[0].title, 'B');
});

test('text without spaces keeps its order', () => {
  const p = [passage('甲', '检索增强生成', 0.80), passage('乙', '检索增强生成可以减少幻觉', 0.79)];
  assert.deepEqual(reorderBySharedWords('检索增强生成可以减少幻觉', p, 0.1), p);
});

const SENTENCE = 'explanations increase trust in automated advice';

const hit = (itemPk: number, similarity: number, extra: Partial<SearchResult> = {}): SearchResult => ({
  itemPk, itemId: itemPk * 10, libraryKey: 'user', itemKey: `KEY${itemPk}`,
  title: `Paper ${itemPk}`, similarity, textSource: 'content', chunkText: `passage ${itemPk}`, ...extra,
});

const candidate = (libraryKey: string, textSource = 'content') =>
  ({ itemPk: 1, libraryKey, textSource: textSource as any });

/** Libraries of the passages the fake index holds: the user's is 1, group 7 is 5. */
const libraryIDs: Record<string, number> = { user: 1, 'group:7': 5 };

function fake(options: { hits?: SearchResult[]; keys?: string[]; percent?: number; median?: number } = {}) {
  const keys = options.keys ?? ['user', 'group:7'];
  const calls = {
    search: [] as Array<{ text: string; options: SearchOptions }>,
    median: [] as number[],
    best: [] as Array<{ sentence: string; filter: CandidateFilter }>,
    lookups: [] as string[],
  };
  const deps = {
    engine: {
      search: async (text: string, opts: SearchOptions = {}) => {
        calls.search.push({ text, options: opts });
        return options.hits ?? [];
      },
      bestSimilarity: async (sentence: string, filter?: CandidateFilter) => {
        calls.best.push({ sentence, filter: filter! });
        return 0.7;
      },
      countPapers: async (filter?: CandidateFilter) =>
        keys.filter((k) => !filter || filter(candidate(k))).length,
    },
    median: async (papers: number, best: (s: string) => Promise<number | null>) => {
      calls.median.push(papers);
      await best('off topic');
      return options.median ?? 0.705;
    },
    minSimilarityPercent: () => options.percent ?? 30,
    libraryIDFromKey: (key: string) => {
      calls.lookups.push(key);
      return libraryIDs[key] ?? null;
    },
  };
  return { deps, calls };
}

test('searches for 30 papers above the floor of the model', async () => {
  const { deps, calls } = fake();
  await findRelatedPassages(SENTENCE, null, deps);
  assert.equal(calls.search.length, 1);
  assert.equal(calls.search[0].text, SENTENCE);
  assert.equal(calls.search[0].options.topK, 30);
  assert.equal(+calls.search[0].options.minSimilarity!.toFixed(3), 0.749);
});

test('a higher minimum set by the person wins over the floor', async () => {
  const { deps, calls } = fake({ percent: 80 });
  await findRelatedPassages(SENTENCE, null, deps);
  assert.equal(calls.search[0].options.minSimilarity, 0.8);
});

test('hits keep their scores and are reordered by shared words', async () => {
  const { deps } = fake({
    hits: [
      hit(1, 0.80, { chunkText: 'nothing shared' }),
      hit(2, 0.79, { chunkText: 'automated decisions', pageNumber: 4 }),
    ],
  });
  assert.deepEqual(await findRelatedPassages('how a decision is automated today', null, deps), [
    { itemPk: 2, itemId: 20, title: 'Paper 2', text: 'automated decisions', score: 0.79, page: 4 },
    { itemPk: 1, itemId: 10, title: 'Paper 1', text: 'nothing shared', score: 0.80, page: undefined },
  ]);
});

test('the abstract has no page, a passage of the body keeps its own', async () => {
  // The chunker stores page 1 for every abstract, with or without a PDF
  const { deps } = fake({
    hits: [
      hit(1, 0.9, { textSource: 'summary', pageNumber: 1 }),
      hit(2, 0.8, { textSource: 'findings', pageNumber: 1 }),
    ],
  });
  const found = await findRelatedPassages(SENTENCE, null, deps);
  assert.deepEqual(found!.map((p) => p.page), [undefined, 1]);
});

test('a hit without a local id is left out', async () => {
  const { deps } = fake({ hits: [hit(1, 0.9, { itemId: undefined }), hit(2, 0.89, { itemId: -1 }), hit(3, 0.8)] });
  const found = await findRelatedPassages(SENTENCE, null, deps);
  assert.deepEqual(found!.map((p) => p.itemPk), [3]);
});

test('nothing close enough is an empty list', async () => {
  const { deps } = fake();
  assert.deepEqual(await findRelatedPassages(SENTENCE, null, deps), []);
});

test('notes never compete, in the search or in the calibration', async () => {
  const { deps, calls } = fake();
  await findRelatedPassages(SENTENCE, null, deps);
  const filter = calls.search[0].options.candidateFilter!;
  assert.equal(filter(candidate('user', 'note')), false);
  assert.equal(filter(candidate('user')), true);
  assert.equal(calls.best[0].filter(candidate('user', 'note')), false);
  assert.equal(calls.best[0].filter(candidate('group:7')), true);
});

test('a library limit refuses every other library but not in the calibration', async () => {
  const { deps, calls } = fake();
  await findRelatedPassages(SENTENCE, [5], deps);
  const filter = calls.search[0].options.candidateFilter!;
  assert.equal(filter(candidate('group:7')), true);
  assert.equal(filter(candidate('group:7', 'note')), false);
  assert.equal(filter(candidate('user')), false);
  assert.equal(filter(candidate('group:99')), false);
  assert.equal(calls.best[0].filter(candidate('user')), true);
  // The median belongs to the whole index, however the search is limited.
  assert.deepEqual(calls.median, [2]);
});

test('each library is looked up once per search', async () => {
  const { deps, calls } = fake();
  await findRelatedPassages(SENTENCE, [5], deps);
  const filter = calls.search[0].options.candidateFilter!;
  for (let i = 0; i < 3; i++) {
    filter(candidate('user'));
    filter(candidate('group:7'));
    filter(candidate('group:99'));
  }
  assert.deepEqual(calls.lookups.sort(), ['group:7', 'group:99', 'user']);
});

test('an empty index is null, with no calibration or search', async () => {
  const { deps, calls } = fake({ keys: [] });
  assert.equal(await findRelatedPassages(SENTENCE, null, deps), null);
  assert.deepEqual([calls.median.length, calls.search.length], [0, 0]);
});

test('libraries with nothing to search are null, with no calibration or search', async () => {
  const { deps, calls } = fake({ keys: ['user'] });
  assert.equal(await findRelatedPassages(SENTENCE, [5], deps), null);
  assert.deepEqual([calls.median.length, calls.search.length], [0, 0]);
});

test('a calibration that fails rejects the search', async () => {
  const { deps, calls } = fake();
  deps.median = async () => { throw new Error('no calibration'); };
  await assert.rejects(findRelatedPassages(SENTENCE, null, deps), /no calibration/);
  assert.equal(calls.search.length, 0);
});

test('by default the minimum and the medians come from the prefs', async () => {
  const stored = JSON.stringify({ 'nomic-embed-text-v1.5': { version: 1, median: 0.705, papers: 1 } });
  const zotero = installZoteroStub({ 'zotseek.minSimilarityPercent': 101, 'zotseek.relevanceFloor': stored });
  const { searchEngine } = await import('../src/core/search-engine');
  const seen: number[] = [];
  Object.assign(searchEngine, {
    countPapers: async () => 1,
    bestSimilarity: async () => 0.6,
    search: async (_: string, o: SearchOptions) => { seen.push(o.minSimilarity!); return []; },
  });

  // 101 is out of range, so the 30% default applies and the stored floor wins.
  await findRelatedPassages(SENTENCE, null);
  zotero.prefs.set('zotseek.minSimilarityPercent', 90);
  await findRelatedPassages(SENTENCE, null);
  assert.deepEqual(seen.map((s) => +s.toFixed(3)), [0.749, 0.9]);

  // Without a stored median it is measured and written back.
  zotero.prefs.delete('zotseek.relevanceFloor');
  zotero.Promise = { delay: async () => {} };
  await findRelatedPassages(SENTENCE, null);
  const written = JSON.parse(zotero.prefs.get('zotseek.relevanceFloor') as string);
  assert.equal(written['nomic-embed-text-v1.5'].median, 0.6);
});

test('a short term also finds passages below the floor that hold its words', async () => {
  const { deps, calls } = fake({
    percent: 80,
    hits: [
      hit(1, 0.85, { chunkText: 'Close in meaning, with other words altogether.' }),
      hit(2, 0.742, { chunkText: 'This is called the white-box paradox by its authors.' }),
      hit(3, 0.741, { chunkText: 'Explanations made people rely on the system more.' }),
    ],
  });
  for (const term of ['white box paradox', 'the white box paradox']) {
    const found = await findRelatedPassages(term, null, deps);
    assert.deepEqual(found!.map((p) => p.itemPk).sort(), [1, 2], term);
  }
  assert.equal(calls.search[0].options.minSimilarity, 0);
  assert.equal(calls.search[0].options.topK, 30);
});

test('a short term with neither is an empty list', async () => {
  const { deps } = fake({ hits: [hit(1, 0.56, { chunkText: 'Decisions under risk were studied for decades.' })] });
  assert.deepEqual(await findRelatedPassages('kahneman tversky', null, deps), []);
});

test('three authors and a year keep to the floor', async () => {
  const { deps, calls } = fake();
  await findRelatedPassages('Smith, Jones, and Brown, 2020', null, deps);
  assert.equal(+calls.search[0].options.minSimilarity!.toFixed(3), 0.749);
});

test('a term is not found by the title stored in front of the passage', async () => {
  const { deps } = fake({
    hits: [hit(1, 0.7, { title: 'The white box paradox', chunkText: 'The white box paradox\n\nParticipants were recruited online for the study.' })],
  });
  assert.deepEqual(await findRelatedPassages('white box paradox', null, deps), []);
});
