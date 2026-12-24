import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  CALIBRATION_VERSION,
  CALIBRATION_SENTENCES,
  median,
  floorFromMedian,
  overlapWeight,
  parseFloorEntries,
  needsCalibration,
  ensureMedian,
  CalibrationDeps,
} from '../src/core/relevance-floor';

describe('the numbers', () => {
  test('floor and weight follow the measured scale', () => {
    assert.equal(median([4, 1, 3, 2]), 2.5);
    assert.equal(+floorFromMedian(0.705).toFixed(3), 0.749);
    assert.equal(+overlapWeight(0.697).toFixed(2), 0.1);
    assert.equal(new Set(CALIBRATION_SENTENCES).size, 20);
  });

  test('the median of an odd list is its middle value, and the list is left alone', () => {
    const values = [3, 1, 2];
    assert.equal(median(values), 2);
    assert.deepEqual(values, [3, 1, 2]);
  });

  test('recalibrates only with no entry, another version, or papers moved by more than 25%', () => {
    const e = { version: CALIBRATION_VERSION, median: 0.7, papers: 100 };
    assert.equal(needsCalibration(undefined, 100), true);
    assert.equal(needsCalibration({ ...e, version: 0 }, 100), true);
    for (const [papers, expected] of [[125, false], [126, true], [75, false], [74, true]] as const) {
      assert.equal(needsCalibration(e, papers), expected, `${papers} papers`);
    }
  });

  test('a damaged pref counts as no entry', () => {
    for (const raw of [undefined, '', 'x', 'null', '[]', '{"m":null}', '{"m":{"version":1}}', '{"m":{"version":1,"median":"0.7","papers":3}}']) {
      assert.deepEqual(parseFloorEntries(raw), {}, String(raw));
    }
  });
});

/** An index where the n-th search scores n/100, so the median of 20 is 0.105. */
function deps(pref = '', overrides: Partial<CalibrationDeps> = {}) {
  const state = { pref, model: 'm', searched: [] as string[], pauses: 0, writes: 0 };
  const d: CalibrationDeps = {
    papers: 100,
    activeModelId: () => state.model,
    best: async (sentence) => state.searched.push(sentence) / 100,
    pause: async () => { state.pauses++; },
    read: () => state.pref,
    write: (raw) => { state.pref = raw; state.writes++; },
    ...overrides,
  };
  return { d, state };
}

const entry = (value: number) => ({ version: CALIBRATION_VERSION, median: value, papers: 100 });

describe('ensureMedian', () => {
  test('a valid entry makes no search', async () => {
    const { d, state } = deps(JSON.stringify({ m: entry(0.7) }));
    assert.equal(await ensureMedian(d), 0.7);
    assert.equal(state.searched.length, 0);
    assert.equal(state.writes, 0);
  });

  test('a first run searches the 20 sentences, pauses after each and keeps other models', async () => {
    const { d, state } = deps(JSON.stringify({ other: entry(0.35) }));
    assert.equal(+(await ensureMedian(d)).toFixed(3), 0.105);
    assert.deepEqual(state.searched, [...CALIBRATION_SENTENCES]);
    assert.equal(state.pauses, 20);
    const stored = parseFloorEntries(state.pref);
    assert.deepEqual(stored.other, entry(0.35));
    assert.equal(stored.m.version, CALIBRATION_VERSION);
    assert.equal(stored.m.papers, 100);
    assert.equal(+stored.m.median.toFixed(3), 0.105);
  });

  test('an entry another model gained during the run is not lost', async () => {
    const { d, state } = deps('', {
      pause: async () => { state.pref = JSON.stringify({ other: entry(0.35) }); },
    });
    await ensureMedian(d);
    assert.deepEqual(Object.keys(parseFloorEntries(state.pref)).sort(), ['m', 'other']);
  });

  test('two callers at once share one run', async () => {
    const { d, state } = deps();
    const [a, b] = await Promise.all([ensureMedian(d), ensureMedian(d)]);
    assert.equal(a, b);
    assert.equal(state.searched.length, 20);
    assert.equal(state.writes, 1);
  });

  test('a failed search stores nothing and the next call runs again', async () => {
    let fail = true;
    const { d, state } = deps('', {
      best: async () => {
        if (fail) throw new Error('search failed');
        return 0.5;
      },
    });
    await assert.rejects(ensureMedian(d), /search failed/);
    assert.equal(state.writes, 0);
    fail = false;
    assert.equal(await ensureMedian(d), 0.5);
    assert.equal(state.writes, 1);
  });

  test('a search with nothing competing rejects and stores nothing', async () => {
    const { d, state } = deps('', { best: async () => null });
    await assert.rejects(ensureMedian(d));
    assert.equal(state.writes, 0);
  });

  for (const at of [10, 20]) {
    test(`a model changed during search ${at} rejects and stores nothing`, async () => {
      let searches = 0;
      const { d, state } = deps('', {
        best: async () => {
          if (++searches === at) state.model = 'another';
          return 0.5;
        },
      });
      await assert.rejects(ensureMedian(d));
      assert.equal(state.writes, 0);
      assert.equal(searches, at);
    });
  }
});
