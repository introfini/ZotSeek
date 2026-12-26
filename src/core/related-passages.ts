/**
 * The papers to show for a sentence being written: the closest passage of each,
 * above the model's relevance floor, the ones sharing the sentence's words first.
 *
 * The name of a concept scores lower than a sentence does, even against the
 * passage that defines it, so for one a passage that says it is enough. Only
 * among the closest papers: that is what leaves out those that merely cite two
 * typed surnames, which the model places nowhere near.
 *
 * Whether the text is worth searching for is the caller's decision, and so is
 * what to leave out of the list (papers already cited) and how much of it to show.
 */

import { localLibraryIDFromKey } from './identity-resolver';
import { getActiveModelId } from './model-registry';
import { ensureMedian, floorFromMedian, overlapWeight } from './relevance-floor';
import { CandidateFilter, searchEngine, SearchEngine } from './search-engine';
import { contentWords, hasCjk, holdsTerm, looksLikeStatement, matchedText } from '../utils/statement-text';

declare const Zotero: any;

/** How many papers are reordered; a lower ranked one is never brought in. */
const TOP_K = 30;

export interface RelatedPassage {
  itemPk: number;
  itemId: number;
  title: string;
  text: string;
  /** Similarity to the sentence, without what shared words added to the rank. */
  score: number;
  page?: number;
}

export interface RelatedPassagesDeps {
  engine: Pick<SearchEngine, 'search' | 'bestSimilarity' | 'countPapers'>;
  median(papers: number, best: (s: string) => Promise<number | null>): Promise<number>;
  minSimilarityPercent(): number;
  libraryIDFromKey(key: string): number | null;
}

function defaultDeps(): RelatedPassagesDeps {
  return {
    engine: searchEngine,
    median: (papers, best) => ensureMedian({
      papers,
      best,
      activeModelId: getActiveModelId,
      pause: () => Zotero.Promise.delay(0),
      read: () => Zotero.Prefs.get('zotseek.relevanceFloor', true),
      write: (raw) => Zotero.Prefs.set('zotseek.relevanceFloor', raw, true),
    }),
    minSimilarityPercent: () => {
      const percent = Zotero.Prefs.get('zotseek.minSimilarityPercent', true);
      return typeof percent === 'number' && percent >= 0 && percent <= 100 ? percent : 30;
    },
    libraryIDFromKey: localLibraryIDFromKey,
  };
}

/** Words cut to 7 letters, so that endings do not keep two forms of a word apart. */
function wordStems(text: string): Set<string> {
  return new Set(contentWords(text).filter((w) => !hasCjk(w)).map((w) => w.slice(0, 7)));
}

/** Adds up to `weight` to a passage's rank for the query words it shares, rare ones counting more. */
export function reorderBySharedWords(query: string, passages: RelatedPassage[], weight: number): RelatedPassage[] {
  const words = passages.map((p) => wordStems(`${p.title} ${p.text}`));
  const terms = [...wordStems(query)].map((term) => {
    const found = words.filter((w) => w.has(term)).length;
    return { term, rarity: Math.log(1 + passages.length / (1 + found)) };
  });
  const total = terms.reduce((sum, t) => sum + t.rarity, 0);

  return passages
    .map((passage, i) => {
      const shared = terms.reduce((sum, t) => sum + (words[i].has(t.term) ? t.rarity : 0), 0);
      return { passage, rank: passage.score + (total ? (weight * shared) / total : 0) };
    })
    .sort((a, b) => b.rank - a.rank)
    .map((ranked) => ranked.passage);
}

const notNotes: CandidateFilter = (candidate) => candidate.textSource !== 'note';

/** Passages other than notes, from these libraries only. */
function fromLibraries(libraryIDs: number[], libraryIDFromKey: (key: string) => number | null): CandidateFilter {
  // The filter runs once per passage and resolving a group asks Zotero.
  const allowed = new Map<string, boolean>();
  return (candidate) => {
    if (!notNotes(candidate)) return false;
    let allow = allowed.get(candidate.libraryKey);
    if (allow === undefined) {
      const id = libraryIDFromKey(candidate.libraryKey);
      allow = id !== null && libraryIDs.includes(id);
      allowed.set(candidate.libraryKey, allow);
    }
    return allow;
  };
}

/**
 * Up to 30 papers related to the text, best first. `libraryIDs` limits where
 * they come from, null for no limit. Returns null when there was nothing to
 * search, and an empty list when nothing was close enough.
 */
export async function findRelatedPassages(
  text: string,
  libraryIDs: number[] | null,
  deps: RelatedPassagesDeps = defaultDeps()
): Promise<RelatedPassage[] | null> {
  // The median is measured on the whole index, so it is counted on it too.
  const papers = await deps.engine.countPapers(notNotes);
  if (papers === 0) return null;

  let candidateFilter = notNotes;
  if (libraryIDs) {
    candidateFilter = fromLibraries(libraryIDs, deps.libraryIDFromKey);
    if ((await deps.engine.countPapers(candidateFilter)) === 0) return null;
  }

  const median = await deps.median(papers, (sentence) => deps.engine.bestSimilarity(sentence, notNotes));
  const floor = Math.max(floorFromMedian(median), deps.minSimilarityPercent() / 100);
  const isTerm = !looksLikeStatement(text);
  const results = await deps.engine.search(text, {
    topK: TOP_K,
    minSimilarity: isTerm ? 0 : floor,
    candidateFilter,
  });

  const passages: RelatedPassage[] = [];
  for (const r of results) {
    // The vector cache marks an item this Zotero does not have with -1.
    if (r.itemId === undefined || r.itemId < 0) continue;
    if (isTerm && r.similarity < floor && !holdsTerm(matchedText(r.chunkText ?? '', r.title), text)) continue;
    passages.push({
      itemPk: r.itemPk,
      itemId: r.itemId,
      title: r.title,
      text: r.chunkText ?? '',
      score: r.similarity,
      // An abstract is not on a page: the chunker stores 1 for it
      page: r.textSource === 'summary' ? undefined : r.pageNumber,
    });
  }

  return reorderBySharedWords(text, passages, overlapWeight(median));
}
