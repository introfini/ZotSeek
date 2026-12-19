import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  REPAIR_VERSION, itemIdFromChunkId, planBatchWrites, inferIndexedMode, shouldIncludeNotes,
  repairReasons, keepExistingOnEmptyFullExtraction, keepExistingWhenFileMissing, canRunRepair, parseVersionMap,
  decideRepairOffer, recordRepairOutcome, emptyRepairSummary, estimateRepairMinutes, repairDurationArgs,
} from '../src/core/index-integrity';

const profile = (o: Partial<{ contentHash: string | null; chunkCount: number; sourceCounts: Record<string, number>; nullNoteKeyCount: number }> = {}) =>
  ({ contentHash: 'h1', chunkCount: 3, sourceCounts: { summary: 1, content: 2 }, nullNoteKeyCount: 0, ...o });

describe('itemIdFromChunkId', () => {
  test('parses the item id before the last underscore', () => assert.equal(itemIdFromChunkId('1234_7'), 1234));
  test('malformed ids give NaN', () => assert.ok(Number.isNaN(itemIdFromChunkId('abc'))));
});

describe('planBatchWrites (#53)', () => {
  const items = [{ itemId: 1, chunkIds: ['1_0', '1_1'] }, { itemId: 2, chunkIds: ['2_0', '2_1'] }];
  test('an item with no failures is written in full with its item_models row', () => {
    const r = planBatchWrites({ items, embedded: new Set(['1_0', '1_1', '2_0', '2_1']), failedItemIds: new Set(), alreadyIndexedIds: new Set() });
    assert.deepEqual([...r.writeChunkIds].sort(), ['1_0', '1_1', '2_0', '2_1']);
    assert.equal(r.skipItemModelsFor.size, 0);
    assert.equal(r.keptOldItemIds.size, 0);
  });
  test('a first-time item with a failure writes its good chunks and no item_models row', () => {
    const r = planBatchWrites({ items, embedded: new Set(['1_0', '2_0', '2_1']), failedItemIds: new Set([1]), alreadyIndexedIds: new Set() });
    assert.deepEqual([...r.writeChunkIds].sort(), ['1_0', '2_0', '2_1']);
    assert.deepEqual([...r.skipItemModelsFor], [1]);
  });
  test('an already-indexed item with a failure writes nothing and keeps its old chunks', () => {
    const r = planBatchWrites({ items, embedded: new Set(['1_0', '2_0', '2_1']), failedItemIds: new Set([1]), alreadyIndexedIds: new Set([1, 2]) });
    assert.deepEqual([...r.writeChunkIds].sort(), ['2_0', '2_1']);
    assert.deepEqual([...r.keptOldItemIds], [1]);
    assert.equal(r.skipItemModelsFor.size, 0);
  });
  test('an already-indexed item whose every chunk failed keeps its old chunks', () => {
    const r = planBatchWrites({ items, embedded: new Set(['2_0', '2_1']), failedItemIds: new Set([1]), alreadyIndexedIds: new Set([1]) });
    assert.ok(![...r.writeChunkIds].some((id) => id.startsWith('1_')));
    assert.deepEqual([...r.keptOldItemIds], [1]);
  });
});

describe('per-item repair mode (option A)', () => {
  test('document chunks mean full mode', () => assert.equal(inferIndexedMode(profile()), 'full'));
  test('summary and notes only mean abstract mode', () =>
    assert.equal(inferIndexedMode(profile({ sourceCounts: { summary: 1, note: 2 } })), 'abstract'));
  test('notes are included only when the item already has note chunks', () => {
    assert.equal(shouldIncludeNotes(profile({ sourceCounts: { summary: 1, note: 1 } })), true);
    assert.equal(shouldIncludeNotes(profile()), false);
  });
});

describe('repairReasons', () => {
  test('a matching item needs nothing', () => assert.deepEqual(repairReasons(profile(), { contentHash: 'h1', chunkCount: 3 }), []));
  test('a changed hash (#68)', () => assert.deepEqual(repairReasons(profile(), { contentHash: 'h2', chunkCount: 3 }), ['content-changed']));
  test('missing chunks under the same hash (#53)', () => assert.deepEqual(repairReasons(profile({ chunkCount: 2 }), { contentHash: 'h1', chunkCount: 3 }), ['chunk-count-differs']));
  test('note chunks without note_key (#52)', () => assert.deepEqual(repairReasons(profile({ nullNoteKeyCount: 4 }), { contentHash: 'h1', chunkCount: 3 }), ['note-links-missing']));
  test('reasons accumulate', () => assert.equal(repairReasons(profile({ chunkCount: 1, nullNoteKeyCount: 1 }), { contentHash: 'h2', chunkCount: 3 }).length, 3));
});

describe('guards', () => {
  test('keeps existing chunks when a full re-extraction of a PDF item has no document text', () => {
    assert.equal(keepExistingOnEmptyFullExtraction('full', false, true), true);
    assert.equal(keepExistingOnEmptyFullExtraction('full', true, true), false);
    assert.equal(keepExistingOnEmptyFullExtraction('full', false, false), false);
    assert.equal(keepExistingOnEmptyFullExtraction('abstract', false, true), false);
  });
  test('keeps a Full Document item whose PDF or snapshot file is not on this computer', () => {
    // Zotero would serve its full-text cache instead, chunked without pages.
    assert.equal(keepExistingWhenFileMissing('full', [true, false]), true);
    assert.equal(keepExistingWhenFileMissing('full', [false]), true);
    assert.equal(keepExistingWhenFileMissing('full', [true, true]), false);
    assert.equal(keepExistingWhenFileMissing('full', []), false);
    assert.equal(keepExistingWhenFileMissing('abstract', [false]), false);
  });
  test('the repair runs only for the model in its scope', () => {
    assert.equal(canRunRepair('nomic-embed-text-v1.5', 'nomic-embed-text-v1.5'), true);
    assert.equal(canRunRepair('nomic-embed-text-v1.5', 'bge-m3'), false);
  });
});

describe('offer gating', () => {
  test('parseVersionMap tolerates junk', () => {
    assert.deepEqual(parseVersionMap('{"bge-m3":1}'), { 'bge-m3': 1 });
    for (const junk of [undefined, '', 'not json', '[1]', '{"a":"x"}']) assert.deepEqual(parseVersionMap(junk), {});
  });
  const s = (o = {}) => ({ done: {}, offered: {}, modelId: 'm', indexedCount: 10, ...o });
  test('offers once for a model with indexed items', () => assert.equal(decideRepairOffer(s()), 'offer'));
  test('nothing once offered', () => assert.equal(decideRepairOffer(s({ offered: { m: REPAIR_VERSION } })), 'nothing'));
  test('nothing once done', () => assert.equal(decideRepairOffer(s({ done: { m: REPAIR_VERSION } })), 'nothing'));
  test('an empty model is marked done without asking', () => assert.equal(decideRepairOffer(s({ indexedCount: 0 })), 'mark-done'));
  test('another model being done does not count', () => assert.equal(decideRepairOffer(s({ done: { other: REPAIR_VERSION } })), 'offer'));
  test('a completed run records done; a cancelled run does not', () => {
    assert.deepEqual(recordRepairOutcome({}, 'm', true), { m: REPAIR_VERSION });
    assert.deepEqual(recordRepairOutcome({ x: 1 }, 'm', false), { x: 1 });
  });
});

test('emptyRepairSummary starts at zero for every reason', () => {
  const e = emptyRepairSummary();
  assert.deepEqual(e.reasons, { 'content-changed': 0, 'chunk-count-differs': 0, 'note-links-missing': 0 });
  assert.equal(e.checked + e.repaired + e.chunksEmbedded, 0);
});

describe('estimateRepairMinutes', () => {
  test('never below one minute', () => assert.equal(estimateRepairMinutes({ fullText: 0, other: 1 }), 1));
  test('Full Document items cost far more than abstract-only ones', () => {
    const full = estimateRepairMinutes({ fullText: 1000, other: 0 });
    const abstractOnly = estimateRepairMinutes({ fullText: 0, other: 1000 });
    assert.ok(full >= 10 * abstractOnly, `${full} vs ${abstractOnly}`);
  });
  test('the measured library: 2,041 Full Document and 560 abstract-only items took 104 min', () => {
    // Full repair run of 2026-12-01: 2,601 items in 6,222 s.
    const m = estimateRepairMinutes({ fullText: 2041, other: 560 });
    assert.ok(m >= 94 && m <= 114, `got ${m} min, measured 104`);
  });
});

describe('repairDurationArgs', () => {
  test('minutes below an hour and a half', () => assert.deepEqual(repairDurationArgs(45), { minutes: 45, hours: 0 }));
  test('whole hours from an hour and a half', () => assert.deepEqual(repairDurationArgs(200), { minutes: 200, hours: 3 }));
});
