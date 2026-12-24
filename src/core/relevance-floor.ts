/**
 * The score below which a passage is not worth showing.
 *
 * Every sentence is close to something, and how close "unrelated" scores depends
 * on the embedding model (about 0.70 on one, 0.35 on another), so the floor is
 * measured per model: sentences on subjects a library is unlikely to cover are
 * searched, and the floor sits a little above what they typically reach.
 *
 * Knows neither the search engine nor Zotero: everything comes through
 * CalibrationDeps.
 */

/** Raise when the sentences or the way they are scored change: stored medians stop being valid. */
export const CALIBRATION_VERSION = 1;

/** The off-topic sentences whose best scores show where "unrelated" sits for a model. */
export const CALIBRATION_SENTENCES: readonly string[] = [
  'Lace makers in Bruges worked with dozens of bobbins on a firm pillow.',
  'Comets develop a tail when solar heating releases gas and dust from the nucleus.',
  'Rice terraces hold water on steep slopes and reduce the erosion of the soil.',
  'The violin bow is rubbed with rosin so that the hair grips the string.',
  'Salmon return to the river where they hatched to lay their eggs.',
  'Persian carpets are knotted by hand on a vertical loom.',
  'The knight is the only chess piece that can jump over the others.',
  'Basalt columns form when thick lava flows cool and contract.',
  'Lighthouse keepers trimmed the wicks and wound the clockwork every few hours.',
  'Olive trees can live for more than a thousand years in dry climates.',
  'Sumo wrestlers throw salt into the ring before each bout.',
  'Mercury expands evenly when heated and was long used in thermometers.',
  'The aqueduct carried water to the city across a valley on two rows of arches.',
  'Snow leopards live at high altitude and hunt wild sheep and ibex.',
  'Tango was first danced in the port districts of Buenos Aires.',
  'Cheese ripened in caves develops a rind of mould and yeast.',
  'Sailors measured the speed of a ship with a knotted rope and a sandglass.',
  'Penguins huddle in turns to keep warm during the Antarctic winter.',
  'Stained glass gets its colour from metal oxides added to the molten glass.',
  'Limestone caves grow stalactites as dripping water leaves calcite behind.',
];

export interface FloorEntry {
  version: number;
  median: number;
  /** Indexed papers when measured. */
  papers: number;
}

export interface CalibrationDeps {
  /** Papers indexed now. */
  papers: number;
  activeModelId(): string;
  /** Best score the sentence reaches, or null when nothing competed. */
  best(sentence: string): Promise<number | null>;
  /** Yields between searches so the window stays responsive. */
  pause(): Promise<void>;
  /** The stored pref, one string for all models. */
  read(): unknown;
  write(raw: string): void;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function floorFromMedian(m: number): number {
  return m + 0.15 * (1 - m);
}

/** How much shared words may add to a score, on the same model's scale. */
export function overlapWeight(m: number): number {
  return 0.33 * (1 - m);
}

/** Entries by model id; anything malformed is dropped, so it is measured again. */
export function parseFloorEntries(raw: unknown): Record<string, FloorEntry> {
  const entries: Record<string, FloorEntry> = {};
  if (typeof raw !== 'string') return entries;
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return entries;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return entries;
  for (const [modelId, value] of Object.entries<any>(parsed)) {
    if (value && [value.version, value.median, value.papers].every(Number.isFinite)) {
      entries[modelId] = { version: value.version, median: value.median, papers: value.papers };
    }
  }
  return entries;
}

export function needsCalibration(entry: FloorEntry | undefined, papers: number): boolean {
  if (!entry || entry.version !== CALIBRATION_VERSION) return true;
  return Math.abs(papers - entry.papers) > 0.25 * entry.papers;
}

const running = new Map<string, Promise<number>>();

/** The active model's median, from the pref when still valid, measured and stored otherwise. */
export async function ensureMedian(deps: CalibrationDeps): Promise<number> {
  const modelId = deps.activeModelId();
  const entry = parseFloorEntries(deps.read())[modelId];
  if (entry && !needsCalibration(entry, deps.papers)) return entry.median;

  let run = running.get(modelId);
  if (!run) {
    run = calibrate(deps, modelId).finally(() => running.delete(modelId));
    running.set(modelId, run);
  }
  return run;
}

async function calibrate(deps: CalibrationDeps, modelId: string): Promise<number> {
  // The model can be switched in Settings mid-run, and scores from two models
  // do not share a scale.
  const assertSameModel = () => {
    if (deps.activeModelId() !== modelId) {
      throw new Error(`Embedding model changed while calibrating ${modelId}`);
    }
  };

  const scores: number[] = [];
  for (const sentence of CALIBRATION_SENTENCES) {
    assertSameModel();
    const score = await deps.best(sentence);
    if (score === null) {
      throw new Error('Nothing to calibrate against: the index did not load or is empty');
    }
    scores.push(score);
    await deps.pause();
  }
  assertSameModel();

  const value = median(scores);
  // Read again: another model may have gained its entry during the searches.
  const entries = parseFloorEntries(deps.read());
  entries[modelId] = { version: CALIBRATION_VERSION, median: value, papers: deps.papers };
  deps.write(JSON.stringify(entries));
  return value;
}
