/**
 * Text helpers for showing passages related to a sentence being written: is
 * the typed text a statement, and which sentence of a passage is worth showing.
 * Pure functions, no Zotero.
 */

import { splitIntoSentences } from './chunker';

const STOPWORDS = new Set((
  'a an and are as at be been by can for from had has have how in into is it its ' +
  'may more not of on or our such than that the their them then there these they this ' +
  'to was we were what when where which while who will with would'
).split(' '));

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/**
 * A period that does not end a sentence: common academic abbreviations and
 * single letters (initials, and the halves of "e.g." and "i.e."). The start is
 * spelled out because `\b` only knows ASCII letters, which made the "o" of
 * "não." an initial.
 */
const ABBREVIATION_END = /(?:^|[^\p{L}\p{M}\p{N}])(?:et al|cf|vs|Figs?|Eqs?|Nos?|pp?|Sect?|Dr|Mr|Ms|etc|e\.g|i\.e|[a-zA-Z])\.$/u;

/**
 * A stop that opens a number written without a leading zero, as in "p < .05".
 * A stop after a word is left out: in "model.12" it is a citation number.
 */
const LEADING_STOP = /(?:^|[\s(\[=<>≤≥±−–~+-])\.$/;

/** Whether a full stop with no space after it sits inside a number or a name. */
function isInnerStop(before: string, after: string): boolean {
  if (!before.endsWith('.')) return false;
  if (/^\d/.test(after) && (/\d\.$/.test(before) || LEADING_STOP.test(before))) return true;
  // Before a capital it is a lost space, before a lone digit a citation number
  return /^\p{Ll}/u.test(after);
}

/** Lowercased words that carry meaning, punctuation removed. */
export function contentWords(text: string): string[] {
  const words = (text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return words.filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

function countCjk(text: string): number {
  return ((text || '').match(CJK) || []).length;
}

export function hasCjk(text: string): boolean {
  return countCjk(text) > 0;
}

/**
 * Whether the typed text reads as a statement to support rather than as an
 * author, a year or a few words of a title.
 */
export function looksLikeStatement(query: string): boolean {
  const text = (query || '').trim();
  // Unspaced scripts have no words to count
  if (countCjk(text) >= 6) return true;
  const words = contentWords(text).filter((w) => !/^\d+$/.test(w));
  return words.length >= 3 && text.split(/\s+/).length >= 4;
}

/** Two-letter words that do not name anything, besides the stopwords: particles of names, mostly. */
const SMALL_WORDS = new Set('al da de di do du el en et he if la le me my no so um up us vs'.split(' '));

/** A year, as in "Smith and Jones 2020". */
const YEAR = /(?:^|\D)(?:1[5-9]|20)\d\d(?!\d)/;

/**
 * The words that name a concept, lowercased. Unlike contentWords(), two letters
 * are enough ("AI ethics"), and in capitals they are never a small word ("IT").
 */
function termWords(text: string): string[] {
  const words = (text || '').match(/[\p{L}\p{N}]+/gu) || [];
  return words
    .filter((word) => {
      const w = word.toLowerCase();
      if (/^[A-Z]{2}$/.test(word)) return true;
      return w.length > 1 && !STOPWORDS.has(w) && !SMALL_WORDS.has(w) && !/^\d+$/.test(w);
    })
    .map((word) => word.toLowerCase());
}

/**
 * Whether to search for the typed text: a statement, or two or more words that
 * can name a concept ("white box paradox"). An author or a year is what Zotero's
 * own search is for, and running the model on "smith 2020" only adds noise.
 */
export function isWorthSearching(query: string): boolean {
  if (looksLikeStatement(query)) return true;
  if (YEAR.test(query || '')) return false;
  return termWords(query).length >= 2;
}

/**
 * Whether the text can be the name of a concept, by the words that carry it:
 * "the white box paradox" is one too, though it has the length of a statement,
 * and so is "human-in-the-loop machine learning".
 */
export function isTerm(query: string): boolean {
  const count = termWords(query).length;
  if (hasCjk(query) || YEAR.test(query || '') || count < 2) return false;
  return count <= 3 || !looksLikeStatement(query);
}

/** Whether one word is the other, or its plural. */
function sameWord(a: string, b: string): boolean {
  const isOrPlural = (one: string, many: string) => many === one || many === `${one}s` ||
    many === `${one}es` || many === one.replace(/y$/, 'ies') || many === one.replace(/is$/, 'es');
  return isOrPlural(a, b) || isOrPlural(b, a);
}

/** Whether one sentence of the text has all the words of the term, in any order. */
export function holdsTerm(text: string, term: string): boolean {
  const wanted = termWords(term);
  if (!wanted.length) return false;
  return displaySentences(text).some((sentence) => {
    const words = termWords(sentence);
    return wanted.every((w) => words.some((word) => sameWord(w, word)));
  });
}

/** A stored passage as text to show, without the title it is stored behind. */
export function matchedText(chunkText: string, title: string): string {
  let text = (chunkText || '').trim();
  if (title && text.toLowerCase().startsWith(title.toLowerCase())) {
    text = text.slice(title.length);
  }
  return text.replace(/\s+/g, ' ').replace(/^[\s.:]+/, '');
}

/**
 * Sentences fit to be shown on their own. Abbreviations, decimals and web
 * addresses are rejoined here and not in splitIntoSentences(), which also
 * decides the passages that are embedded. Fragments of 20 characters or fewer
 * are dropped.
 */
export function displaySentences(text: string): string[] {
  const sentences: string[] = [];
  for (const part of splitIntoSentences(text)) {
    const last = sentences.length - 1;
    if (last >= 0 && (ABBREVIATION_END.test(sentences[last].trim()) || isInnerStop(sentences[last], part))) {
      sentences[last] += part;
    } else {
      sentences.push(part);
    }
  }
  return sentences.map((s) => s.trim()).filter((s) => s.length > 20);
}

/**
 * The sentence of a passage closest in wording to the query. A passage can run
 * to 2,000 tokens and there is room for a line or two. When no sentence shares
 * a word with the query (another language, a paraphrase), the start of the
 * passage is returned: a true excerpt, only not a targeted one.
 */
export function bestSentence(chunkText: string, query: string, title = ''): string {
  const text = matchedText(chunkText, title);
  if (!text) return '';

  const terms = new Set(contentWords(query));
  const sentences = displaySentences(text);
  let best = '';
  let bestScore = 0;
  for (const sentence of sentences) {
    const words = new Set(contentWords(sentence));
    let shared = 0;
    for (const term of terms) if (words.has(term)) shared++;
    // Among equal matches prefer the tighter sentence
    const score = shared === 0 ? 0 : shared + 1 / (1 + words.size);
    if (score > bestScore) {
      best = sentence;
      bestScore = score;
    }
  }
  return best || sentences[0] || text;
}
