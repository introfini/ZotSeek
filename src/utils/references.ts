/**
 * References-section detection for the page-aware chunker (issue #68).
 *
 * Zotero's PDFWorker returns page text with one paragraph per line, separated
 * by a single newline and never a blank line. extractParagraphsFromPage then
 * merges any line that does not end a sentence into the next one, so a short
 * "References" line is glued to the back matter before it and the entries
 * after it. The header is therefore found on the raw lines, and located again
 * inside the merged paragraph to split it there.
 *
 * From the header on, the chunker is in the references region for the rest of
 * the document. Inside it only reference-shaped blocks are dropped, so
 * appendices and later chapters are still indexed. Outside it only a numbered
 * entry with an author and a year is dropped, which catches reference lists
 * without a header while leaving numbered lists and cited sentences alone.
 *
 * No lookbehind anywhere: SpiderMonkey has failed silently on it before.
 */

export interface ReferencesHeader {
  /** The header line, trimmed, exactly as it appears in the page text. */
  line: string;
  /** The last non-empty raw line before the header, trimmed; null if none. */
  previousLine: string | null;
}

const HEADER_LINE = new RegExp(
  '^(?:\\d{1,2}\\.?\\s*)?(?:' + [
    'references?(?:\\s+and\\s+notes)?',
    'bibliography',
    'works\\s+cited',
    'literature\\s+cited',
    'références',
    'bibliographie',
    'referências',
    'bibliografia',
    'referencias',
    'bibliografía',
    'literatur',
    'literaturverzeichnis',
  ].join('|') + ')\\s*:?$',
  'iu',
);

/** Surname followed by initials: "Smith, J.", "Hotez PJ,", "Luo, X.S.;". */
const ENTRY_HEAD = "[\\p{Lu}][\\p{L}'’\\-]{1,40},?\\s+[\\p{Lu}](?:\\.|[\\p{Lu}]{0,2}[,;])";
const NUMBERED_ENTRY = new RegExp('^(?:\\[\\d{1,4}\\]|\\d{1,4}\\.)\\s*' + ENTRY_HEAD, 'u');
const ENTRY = new RegExp('^(?:(?:\\[\\d{1,4}\\]|\\d{1,4}\\.)\\s*)?' + ENTRY_HEAD, 'u');
const YEAR = /\b(?:1[89]|20)\d{2}[a-z]?\b/;
const YEAR_WINDOW = 300;

/** A year in parentheses, or a bare year closed by ; . or , (counted once). */
const YEAR_SIGNAL = /\(\s*(?:1[89]|20)\d{2}[a-z]?\s*\)|\b(?:1[89]|20)\d{2}[a-z]?(?=[;.,])/g;
/** volume:pages, "12:445–446", "3(8):e412". */
const VOLUME_PAGES_SIGNAL = /\b\d{1,4}(?:\(\d{1,4}\))?:\s?[eE]?\d{1,6}(?:[-–]\d{1,6})?\b/g;
const DOI_SIGNAL = /\b10\.\d{4,9}\/\S+/g;
/**
 * Author names, in the three orders reference styles use: "Smith, J. A.",
 * "Hotez PJ," and "S. E. Shladover". Dense in reference lists, rare in prose:
 * on 30 real PDFs they let the density rule catch 83% of the text after the
 * header in articles (the rest being appendices, bios and tables) while
 * matching 0.18% of body text, mostly running headers.
 *
 * Each pattern starts only at the beginning of a word (the character before
 * is consumed, since lookbehind is off-limits) and caps the surname at 40
 * letters. Unanchored and uncapped, a long run of capitals such as a sequence
 * listing restarted the match at every letter and backtracked over the rest
 * of the run, which is quadratic.
 */
const WORD_START = "(?:^|[^\\p{L}'’\\-])";
const SURNAME = "[\\p{Lu}][\\p{L}'’\\-]{1,40}";
const AUTHOR_SURNAME_FIRST_SIGNAL = new RegExp(WORD_START + SURNAME + ',\\s(?:[\\p{Lu}]\\.\\s?-?){1,3}', 'gu');
const AUTHOR_VANCOUVER_SIGNAL = new RegExp(WORD_START + SURNAME + '\\s[\\p{Lu}]{1,3}[,.;]', 'gu');
const AUTHOR_INITIALS_FIRST_SIGNAL = new RegExp(WORD_START + '(?:[\\p{Lu}]\\.\\s?-?){1,3}\\s?' + SURNAME, 'gu');

/** Fewest signals a block without an entry head needs to count as references. */
export const REFERENCE_MIN_SIGNALS = 2;
/** At least one signal per this many characters (tuned on real PDFWorker text). */
export const REFERENCE_CHARS_PER_SIGNAL = 60;

export function isReferencesHeaderLine(line: string): boolean {
  return HEADER_LINE.test(line.trim());
}

export function findReferencesHeader(pageText: string): ReferencesHeader | null {
  let previousLine: string | null = null;
  for (const raw of pageText.split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (isReferencesHeaderLine(line)) return { line, previousLine };
    previousLine = line;
  }
  return null;
}

function isBoundary(text: string, index: number): boolean {
  return index <= 0 || index >= text.length || /\s/.test(text[index]);
}

/** Case-sensitive occurrences of `needle` with whitespace or an edge on both sides. */
function boundaryOccurrences(text: string, needle: string): number[] {
  const found: number[] = [];
  let from = 0;
  for (;;) {
    const pos = text.indexOf(needle, from);
    if (pos < 0) return found;
    if (isBoundary(text, pos - 1) && isBoundary(text, pos + needle.length)) found.push(pos);
    from = pos + 1;
  }
}

/**
 * Split the paragraph that holds the header at the header. The header text is
 * removed; every other paragraph is returned unchanged. `regionStart` is the
 * index of the first paragraph after the header, or `paragraphs.length` when
 * the header is not found (the region then starts on the next page).
 */
export function splitAtReferencesHeader(
  paragraphs: string[],
  header: ReferencesHeader,
): { paragraphs: string[]; regionStart: number } {
  for (let i = 0; i < paragraphs.length; i++) {
    const text = paragraphs[i];
    const candidates = boundaryOccurrences(text, header.line);
    if (candidates.length === 0) continue;

    const pos = candidates.find((p) =>
      p === 0 || (header.previousLine !== null && text.slice(0, p).trimEnd().endsWith(header.previousLine)),
    ) ?? candidates[0];

    const before = text.slice(0, pos).trim();
    const after = text.slice(pos + header.line.length).trim();
    const out = paragraphs.slice(0, i);
    if (before) out.push(before);
    const regionStart = out.length;
    if (after) out.push(after);
    out.push(...paragraphs.slice(i + 1));
    return { paragraphs: out, regionStart };
  }
  return { paragraphs, regionStart: paragraphs.length };
}

function hasYearNearStart(text: string): boolean {
  return YEAR.test(text.slice(0, YEAR_WINDOW));
}

/**
 * Outside the references region: a numbered entry ("[12] Smith, J.",
 * "3. Hotez PJ,") with a year near its start. The marker is mandatory, so a
 * sentence opening with "Smith, J. A. (2021) showed" is body text here.
 */
export function startsWithNumberedEntry(text: string): boolean {
  return NUMBERED_ENTRY.test(text) && hasYearNearStart(text);
}

function countSignals(text: string): number {
  return [
    YEAR_SIGNAL, VOLUME_PAGES_SIGNAL, DOI_SIGNAL,
    AUTHOR_SURNAME_FIRST_SIGNAL, AUTHOR_VANCOUVER_SIGNAL, AUTHOR_INITIALS_FIRST_SIGNAL,
  ].reduce((n, signal) => n + (text.match(signal)?.length ?? 0), 0);
}

/**
 * Inside the references region: an entry (marker optional) with a year near
 * its start, or a block dense with reference signals. A paragraph with a
 * single citation stays, so prose after a false or early header survives.
 */
export function isReferenceBlock(text: string): boolean {
  if (ENTRY.test(text) && hasYearNearStart(text)) return true;
  const signals = countSignals(text);
  return signals >= REFERENCE_MIN_SIGNALS && signals * REFERENCE_CHARS_PER_SIGNAL >= text.length;
}
