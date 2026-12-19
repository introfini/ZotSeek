/**
 * Chunker - Semantic section-based chunking for nomic-embed-text-v1.5
 * 
 * Philosophy: With 8K context, chunk by SEMANTIC PURPOSE, not token limits.
 * This improves retrieval quality by creating focused embeddings.
 * 
 * Two clear indexing modes:
 * - abstract: Title + Abstract only (fast, good for most uses)
 * - full: Title + Abstract + PDF sections (thorough, for deep research)
 */

import {
  findReferencesHeader,
  splitAtReferencesHeader,
  isReferenceBlock,
  startsWithNumberedEntry,
} from './references';

export interface Chunk {
  index: number;
  text: string;
  type: 'summary' | 'methods' | 'findings' | 'content' | 'note';
  tokenCount?: number;

  // Stable key of the child note this chunk was cut from ('note' chunks only).
  // Lets a search hit open the note itself instead of only its parent item.
  noteKey?: string;

  // Passage-level location (Phase 2: evidence linking)
  pageNumber?: number;        // 1-based estimated page number
  paragraphIndex?: number;    // 0-based paragraph index within the chunk's source
  startChar?: number;         // Character offset in source fulltext
  endChar?: number;           // End character offset in source fulltext
}

/**
 * Extended chunk with location data for passage-level linking
 */
export interface ChunkWithLocation extends Chunk {
  pageNumber: number;         // 1-based page number (required)
  paragraphIndex: number;     // 0-based paragraph index (required)
  startChar: number;          // Start character offset (required)
  endChar: number;            // End character offset (required)
}

export interface ChunkOptions {
  maxTokens?: number;      // Safety limit (default: 7000)
  maxChunks?: number;      // Max chunks per paper (default: 5)
  maxChars?: number;       // Hard character limit per chunk (must match embedding worker MAX_CHARS)
  totalPages?: number;     // Total pages from Zotero.Fulltext.getPages() for calibrated estimation
  // Index child notes for this run regardless of the zotseek.indexNotes pref.
  // Set by the repair pass, which keeps the notes an item already has and adds
  // none (#52/#53); undefined means "follow the pref".
  includeNotes?: boolean;
}

/**
 * Result of chunking a document, with metadata about whether the chunk
 * limit was hit (causing partial indexing of large papers).
 */
export interface ChunkResult {
  chunks: Chunk[];
  wasTruncated: boolean;   // True if maxChunks limit was reached and there was more content
  pagesIndexed: number;    // Number of pages with at least one chunk (0 in abstract mode)
  pagesTotal: number;      // Total pages in the source document (0 if unknown)
}

// Two clear modes
export type IndexingMode = 'abstract' | 'full';

// Default options for nomic-embed-v1.5 (8192 token limit)
// PERFORMANCE: Smaller chunks embed MUCH faster due to O(n²) attention
// - 7000 tokens: ~45 seconds per chunk (too slow!)
// - 500 tokens: ~0.3-0.5 seconds per chunk (very fast!)
// With paragraph-level chunking, we need many more chunks
const DEFAULT_OPTIONS: Omit<Required<ChunkOptions>, 'totalPages' | 'includeNotes'> = {
  maxTokens: 2000,    // ~6000 chars - larger chunks for better context capture on Firefox 140+
  maxChunks: 100,     // Allow up to 100 paragraphs per paper (covers most papers)
  maxChars: 8000,     // Must match embedding worker MAX_CHARS (hard character ceiling)
};

// Patterns to identify section boundaries
const SECTION_PATTERNS = {
  // Methods-like sections (how the research was done)
  methods: /\n(?=(?:\d+\.?\s*)?(?:Introduction|Background|Literature\s*Review|Related\s*Work|Theoretical\s*Framework|Methods?|Methodology|Materials?\s*(?:and\s*Methods)?|Experimental\s*(?:Setup|Design)?|Study\s*Design|Data\s*(?:Collection|Sources)|Approach|Framework|Model|System|Implementation)\b)/i,
  
  // Findings-like sections (what was discovered)
  findings: /\n(?=(?:\d+\.?\s*)?(?:Results?|Findings|Evaluation|Experiments?|Analysis|Discussion|Implications|Conclusion|Conclusions|Summary|Limitations|Future\s*Work|Recommendations)\b)/i,
};

/**
 * Split text into sentences, each ending in one or more of `.`, `!` or `?`.
 *
 * This replaces `text.match(/[^.!?]+[.!?]+/g) || [text]`, which backtracks
 * quadratically on text with no terminators in it and, past roughly 50,000
 * such characters, exhausts SpiderMonkey's regex stack and throws
 * `InternalError: too much recursion`. That is what aborted a user's whole
 * indexing run in #54: their item was a 99,841-character Python source file
 * with not a single `.`, `!` or `?` in it. Source code, data dumps, CSV
 * exports, logs and Chinese or Japanese text (whose terminators are `。！？`)
 * all have that shape.
 *
 * It finds the same sentences the regex did, and additionally keeps whatever
 * follows the last terminator, which the regex discarded. That discard is
 * worth 0.15% of an oversized paragraph on real PDFs, and the whole document
 * when the terminators all sit near the start: 90,000 characters preceded by
 * one `.` used to index 11 of them. `test/sentence-split.test.ts` pins both
 * halves, that nothing is lost and that breaks only happen after a
 * terminator.
 */
/**
 * ASCII terminators plus the CJK ones (`。！？` and full-width `．`). Chinese
 * and Japanese prose never contains the ASCII set, so without these an
 * oversized CJK paragraph was one unsplittable sentence.
 */
function isSentenceTerminator(c: string): boolean {
  return c === '.' || c === '!' || c === '?' || c === '。' || c === '！' || c === '？' || c === '．';
}

export function splitIntoSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  let i = 0;

  while (i < text.length) {
    if (isSentenceTerminator(text[i])) {
      // Consume the whole run of terminators, as `[.!?]+` does.
      let end = i + 1;
      while (end < text.length && isSentenceTerminator(text[end])) end++;
      // `[^.!?]+` requires at least one preceding non-terminator, so a run
      // that starts where the previous sentence ended is not a sentence of its
      // own. `start` stays put so those characters join the next one rather
      // than being skipped over: text that leads with a terminator would
      // otherwise lose it.
      if (i > start) {
        sentences.push(text.slice(start, end));
        start = end;
      }
      i = end;
      continue;
    }
    i++;
  }

  // Whatever follows the last terminator is a sentence with no boundary of its
  // own. The regex dropped it: harmless on prose, where an oversized paragraph
  // loses 0.15% of itself in a measured sample of real PDFs, and total on the
  // documents this path exists for, where 90,000 characters with a single `.`
  // near the start left 11 characters behind.
  if (start < text.length) sentences.push(text.slice(start));

  // Only an empty string reaches this with nothing collected.
  return sentences.length > 0 ? sentences : [text];
}

/**
 * Characters that are a token each in every tokenizer we ship. WordPiece
 * (nomic) splits every CJK ideograph into its own token; SentencePiece (bge-m3,
 * the e5 family) merges some pairs, so counting one per character is exact for
 * the first and conservative for the rest. CJK and full-width punctuation are
 * tokens of their own as well. Hangul is over-counted (Korean has spaces and
 * WordPiece merges syllables), which only ever makes chunks smaller.
 *
 * \p{Script=…} rather than code-point ranges so the CJK Extension B+ blocks,
 * which sit outside the BMP as surrogate pairs, are counted too.
 */
const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF00-\uFFEF]/gu;

/**
 * Estimate token count for the embedding tokenizer.
 *
 * ~1.3 tokens per whitespace-separated word for English academic text, plus
 * one per CJK character. Chinese and Japanese put no spaces between words, so
 * the word count alone put a 1,500-character paragraph at 2 tokens, under the
 * 15-token paragraph gate, and the paragraph was dropped from the index with
 * no truncation flag set (issue #60).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cjk = text.match(CJK_CHAR);
  const cjkCount = cjk ? cjk.length : 0;
  // Replace rather than strip so a CJK run never glues two Latin words together.
  const latin = cjkCount ? text.replace(CJK_CHAR, ' ') : text;
  const words = latin.split(/\s+/).filter(w => w.length > 0);
  return cjkCount + Math.ceil(words.length * 1.3);
}

/**
 * Split a single oversized chunk into multiple chunks at sentence boundaries,
 * respecting a hard character limit. Preserves metadata (page, paragraph, type).
 */
function splitChunkByCharLimit(chunk: Chunk, maxChars: number): Chunk[] {
  if (chunk.text.length <= maxChars) return [chunk];

  // Extract title prefix (everything before first \n\n) to prepend to each sub-chunk
  const separatorIdx = chunk.text.indexOf('\n\n');
  const titlePrefix = separatorIdx >= 0 ? chunk.text.substring(0, separatorIdx) : '';
  const body = separatorIdx >= 0 ? chunk.text.substring(separatorIdx + 2) : chunk.text;
  const prefixLen = titlePrefix.length + 2; // +2 for \n\n
  const availableChars = maxChars - prefixLen;

  if (availableChars <= 0) {
    // Title alone exceeds limit; just truncate the whole chunk
    return [{ ...chunk, text: chunk.text.substring(0, maxChars) }];
  }

  const sentences = splitIntoSentences(body);
  const result: Chunk[] = [];
  let currentText = '';

  const flush = () => {
    if (!currentText.trim()) return;
    result.push({
      ...chunk,
      index: 0, // Re-indexed by caller
      text: titlePrefix ? `${titlePrefix}\n\n${currentText.trim()}` : currentText.trim(),
      tokenCount: estimateTokens(currentText),
    });
    currentText = '';
  };

  // Longest prefix that fits without ending in the middle of a character. A
  // cut at a code-unit boundary can leave half of an astral character at the
  // end of one chunk and half at the start of the next, and astral characters
  // are ordinary in the scripts most likely to reach this path.
  const fittingLength = (text: string): number => {
    const code = text.charCodeAt(availableChars - 1);
    const splitsPair = code >= 0xd800 && code <= 0xdbff;
    const end = splitsPair ? availableChars - 1 : availableChars;
    return end > 0 ? end : availableChars;
  };

  for (const sentence of sentences) {
    let remaining = sentence;

    // A single "sentence" longer than the limit used to be capped with
    // substring() and the remainder thrown away, silently and without setting
    // any truncation flag, so the item was written as fully indexed with most
    // of its text missing. A sentence only gets this long when the text has no
    // sentence boundaries in it at all: tables lifted out of PDFs, data
    // appendices, source code, bad OCR, and Chinese or Japanese text, whose
    // terminators are not the ASCII ones splitIntoSentences looks for. It is
    // emitted as consecutive slices instead.
    while (remaining.length > availableChars) {
      flush();
      const end = fittingLength(remaining);
      currentText = remaining.slice(0, end);
      remaining = remaining.slice(end);
      flush();
    }

    if (currentText.length + remaining.length > availableChars && currentText.trim()) {
      flush();
      currentText = remaining;
    } else {
      currentText += remaining;
    }
  }

  flush();

  return result;
}

/**
 * Post-process chunks to enforce a hard character limit.
 * Splits any chunk exceeding maxChars at sentence boundaries.
 * This catches chunks that slip through the token-based limits due to
 * the variable token-to-character ratio in academic text.
 */
/**
 * Post-process chunks to enforce a hard character limit and report whether
 * the maxChunks ceiling was hit while there was still content to add.
 */
function enforceCharLimitEx(
  chunks: Chunk[],
  maxChars: number,
  maxChunks: number,
): { chunks: Chunk[]; truncatedByCharLimit: boolean } {
  const result: Chunk[] = [];
  let truncatedByCharLimit = false;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (result.length >= maxChunks) {
      truncatedByCharLimit = true;
      break;
    }

    if (chunk.text.length <= maxChars) {
      result.push(chunk);
    } else {
      const subChunks = splitChunkByCharLimit(chunk, maxChars);
      for (let j = 0; j < subChunks.length; j++) {
        if (result.length >= maxChunks) {
          // We dropped at least one sub-chunk of this oversized chunk
          truncatedByCharLimit = true;
          break;
        }
        result.push(subChunks[j]);
      }
    }
  }

  // Re-index
  for (let i = 0; i < result.length; i++) {
    result[i].index = i;
  }

  return { chunks: result, truncatedByCharLimit };
}

// ═══════════════════════════════════════════════════════════════════════════
// PAGE ESTIMATION UTILITIES (Phase 2: passage-level location)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Default characters per page for academic papers (fallback)
 * Based on: ~3000 chars for a typical double-column PDF page
 */
const DEFAULT_CHARS_PER_PAGE = 3000;

/**
 * Page estimation context - allows calibrated estimation per document
 * When totalPages is known (from Zotero.Fulltext.getPages), we can calculate
 * the actual chars/page for this specific document.
 */
export interface PageEstimationContext {
  totalChars: number;      // Total characters in fulltext
  totalPages?: number;     // Total pages from Zotero (if available)
  charsPerPage: number;    // Calculated or default chars per page
}

/**
 * Create a page estimation context for a document
 * Uses calibrated chars/page when totalPages is available from Zotero
 */
export function createPageEstimationContext(
  totalChars: number,
  totalPages?: number
): PageEstimationContext {
  // If we know the total pages, calculate actual chars per page for this document
  const charsPerPage = (totalPages && totalPages > 0)
    ? Math.floor(totalChars / totalPages)
    : DEFAULT_CHARS_PER_PAGE;

  return {
    totalChars,
    totalPages,
    charsPerPage,
  };
}

/**
 * Estimate page number from character offset in fulltext
 * Returns 1-based page number
 *
 * @param charOffset - Character position in the fulltext
 * @param context - Optional calibration context (uses default if not provided)
 */
export function estimatePageNumber(
  charOffset: number,
  context?: PageEstimationContext
): number {
  if (charOffset <= 0) return 1;

  const charsPerPage = context?.charsPerPage || DEFAULT_CHARS_PER_PAGE;

  // Clamp to totalPages if known
  const estimatedPage = Math.floor(charOffset / charsPerPage) + 1;
  if (context?.totalPages) {
    return Math.min(estimatedPage, context.totalPages);
  }
  return estimatedPage;
}

/**
 * Estimate which page a text range falls on (using midpoint)
 */
export function estimatePageForRange(
  startChar: number,
  endChar: number,
  context?: PageEstimationContext
): number {
  const midpoint = (startChar + endChar) / 2;
  return estimatePageNumber(midpoint, context);
}

/**
 * Count paragraphs in text up to a given position
 * Paragraphs are separated by double newlines
 */
export function countParagraphsUpTo(text: string, charPosition: number): number {
  if (charPosition <= 0) return 0;
  const textUpTo = text.substring(0, charPosition);
  const paragraphs = textUpTo.split(/\n\n+/);
  return paragraphs.length - 1; // 0-indexed
}

/**
 * Location tracking context for chunking
 */
export interface LocationContext {
  sourceText: string;           // The full source text
  currentCharOffset: number;    // Current position in source text
  paragraphCount: number;       // Running paragraph count
}

/**
 * Truncate text to approximately maxTokens, ending at sentence boundary
 */
function truncateToTokens(text: string, maxTokens: number): string {
  const currentTokens = estimateTokens(text);
  if (currentTokens <= maxTokens) return text;
  
  // Estimate character position
  const ratio = maxTokens / currentTokens;
  const targetLength = Math.floor(text.length * ratio * 0.95); // 5% safety margin
  
  // Find sentence boundary
  const truncated = text.substring(0, targetLength);
  const lastSentence = Math.max(
    truncated.lastIndexOf('. '),
    truncated.lastIndexOf('.\n'),
    truncated.lastIndexOf('? '),
    truncated.lastIndexOf('! ')
  );
  
  if (lastSentence > targetLength * 0.5) {
    return truncated.substring(0, lastSentence + 1).trim();
  }
  
  return truncated.trim() + '...';
}

/**
 * Split a large text into multiple chunks at paragraph boundaries
 * Returns array of chunks, each within maxTokens limit
 *
 * @param sourceStartOffset - Character offset where this text starts in full source (for location)
 * @param paragraphStartIndex - Starting paragraph index (for location tracking)
 * @param pageContext - Optional calibration context for accurate page estimation
 */
function splitTextIntoChunks(
  text: string,
  titlePrefix: string,
  maxTokens: number,
  type: 'methods' | 'findings' | 'content' | 'note',
  sourceStartOffset: number = 0,
  paragraphStartIndex: number = 0,
  pageContext?: PageEstimationContext
): Chunk[] {
  const chunks: Chunk[] = [];
  const titleTokens = estimateTokens(titlePrefix) + 10; // Buffer for newlines
  const availableTokens = maxTokens - titleTokens;
  
  // If text fits in one chunk, return it with location data
  const textTokens = estimateTokens(text);
  if (textTokens <= availableTokens) {
    const startChar = sourceStartOffset;
    const endChar = sourceStartOffset + text.length;
    chunks.push({
      index: 0,
      text: `${titlePrefix}\n\n${text}`,
      type,
      tokenCount: textTokens + titleTokens,
      // Location data (Phase 2) - uses calibrated page estimation
      startChar,
      endChar,
      pageNumber: estimatePageForRange(startChar, endChar, pageContext),
      paragraphIndex: paragraphStartIndex,
    });
    return chunks;
  }
  
  // Split into paragraphs with position tracking
  const paragraphSplits = text.split(/\n\n+/);
  const paragraphs: Array<{ text: string; start: number; end: number }> = [];
  let searchPos = 0;
  for (const p of paragraphSplits) {
    if (p.trim().length > 50) {
      const idx = text.indexOf(p, searchPos);
      const start = idx >= 0 ? idx : searchPos;
      paragraphs.push({ text: p, start, end: start + p.length });
      searchPos = start + p.length;
    }
  }

  let currentChunk = '';
  let currentTokens = 0;
  // Location tracking
  let chunkStartChar = sourceStartOffset;
  let chunkEndChar = sourceStartOffset;
  let chunkParagraphIdx = paragraphStartIndex;
  let runningParagraphIdx = paragraphStartIndex;
  
  // Helper to flush current chunk with location data (uses calibrated page estimation)
  const flushCurrentChunk = () => {
    if (currentChunk.trim()) {
      chunks.push({
        index: chunks.length,
        text: `${titlePrefix}\n\n${currentChunk.trim()}`,
        type,
        tokenCount: currentTokens + titleTokens,
        // Location data - uses calibrated page estimation
        startChar: chunkStartChar,
        endChar: chunkEndChar,
        pageNumber: estimatePageForRange(chunkStartChar, chunkEndChar, pageContext),
        paragraphIndex: chunkParagraphIdx,
      });
    }
  };

  for (const para of paragraphs) {
    const paraTokens = estimateTokens(para.text);
    const paraStartChar = sourceStartOffset + para.start;
    const paraEndChar = sourceStartOffset + para.end;

    // If single paragraph is too large, split it by sentences
    if (paraTokens > availableTokens) {
      // Flush current chunk first
      flushCurrentChunk();
      currentChunk = '';
      currentTokens = 0;
      chunkStartChar = paraStartChar;
      chunkParagraphIdx = runningParagraphIdx;

      // Split paragraph by sentences
      const sentences = splitIntoSentences(para.text);
      for (const sentence of sentences) {
        const sentTokens = estimateTokens(sentence);
        if (currentTokens + sentTokens > availableTokens && currentChunk.trim()) {
          chunkEndChar = paraStartChar + currentChunk.length;
          flushCurrentChunk();
          currentChunk = sentence;
          currentTokens = sentTokens;
          chunkStartChar = chunkEndChar;
          chunkParagraphIdx = runningParagraphIdx;
        } else {
          currentChunk += sentence;
          currentTokens += sentTokens;
        }
      }
      chunkEndChar = paraEndChar;
    }
    // Check if adding this paragraph would exceed limit
    else if (currentTokens + paraTokens > availableTokens) {
      // Save current chunk and start new one
      flushCurrentChunk();
      currentChunk = para.text + '\n\n';
      currentTokens = paraTokens;
      chunkStartChar = paraStartChar;
      chunkEndChar = paraEndChar;
      chunkParagraphIdx = runningParagraphIdx;
    } else {
      if (currentChunk === '') {
        chunkStartChar = paraStartChar;
        chunkParagraphIdx = runningParagraphIdx;
      }
      currentChunk += para.text + '\n\n';
      currentTokens += paraTokens;
      chunkEndChar = paraEndChar;
    }

    runningParagraphIdx++;
  }

  // Don't forget the last chunk
  flushCurrentChunk();

  return chunks;
}

/**
 * Semantic section with location offset
 */
interface SemanticSection {
  text: string;
  startOffset: number;  // Character offset in source fulltext
}

/**
 * Split fulltext into semantic sections (methods vs findings)
 * Now returns offsets for location tracking
 */
function splitIntoSemanticSections(fulltext: string): {
  methods: SemanticSection | null;
  findings: SemanticSection | null;
} {
  // Try to find the boundary between methods and findings
  const findingsMatch = SECTION_PATTERNS.findings.exec(fulltext);

  if (findingsMatch && findingsMatch.index && findingsMatch.index > 500) {
    const methodsText = fulltext.substring(0, findingsMatch.index).trim();
    const findingsText = fulltext.substring(findingsMatch.index).trim();

    // Find actual start offsets (accounting for trim)
    const methodsStart = fulltext.indexOf(methodsText);
    const findingsStart = findingsMatch.index + (fulltext.substring(findingsMatch.index).indexOf(findingsText.substring(0, 50)));

    return {
      methods: methodsText.length > 300 ? { text: methodsText, startOffset: methodsStart >= 0 ? methodsStart : 0 } : null,
      findings: findingsText.length > 300 ? { text: findingsText, startOffset: findingsStart >= 0 ? findingsStart : findingsMatch.index } : null,
    };
  }

  // No clear boundary found - return null to trigger fallback
  return { methods: null, findings: null };
}

/**
 * Main chunking function - simplified for nomic-embed-v1.5
 * 
 * @param title - Paper title (prepended to each chunk for context)
 * @param abstract - Paper abstract
 * @param fulltext - Full text from PDF
 * @param mode - 'abstract' or 'full'
 * @param options - Chunking options
 */
export function chunkDocument(
  title: string,
  abstract: string | null,
  fulltext: string | null,
  mode: IndexingMode,
  options: ChunkOptions = {}
): Chunk[] {
  return chunkDocumentEx(title, abstract, fulltext, mode, options).chunks;
}

/**
 * Extended version of chunkDocument that also reports whether the chunk
 * limit was hit (so the caller can warn the user about partial indexing).
 */
export function chunkDocumentEx(
  title: string,
  abstract: string | null,
  fulltext: string | null,
  mode: IndexingMode,
  options: ChunkOptions = {}
): ChunkResult {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const chunks: Chunk[] = [];
  let wasTruncated = false;
  
  // Prepare title prefix (truncate if extremely long)
  const titlePrefix = title.length > 300 
    ? title.substring(0, 300) + '...' 
    : title;
  
  // ═══════════════════════════════════════════════════════════════════════
  // CHUNK 1: Summary (always included in both modes)
  // Purpose: "What is this paper about?"
  // Note: Summary chunks don't have fulltext location (they come from metadata)
  // ═══════════════════════════════════════════════════════════════════════
  const summaryText = abstract && abstract.length > 50
    ? `${titlePrefix}\n\n${abstract}`
    : titlePrefix;

  chunks.push({
    index: 0,
    text: summaryText,
    type: 'summary',
    tokenCount: estimateTokens(summaryText),
    // Summary has no fulltext location (comes from item metadata, not PDF)
    pageNumber: 1,  // Abstracts are typically on page 1
    paragraphIndex: 0,
    startChar: undefined,  // No fulltext offset for metadata-sourced chunks
    endChar: undefined,
  });
  
  // For abstract mode, we're done
  if (mode === 'abstract') {
    const enforced = enforceCharLimitEx(chunks, opts.maxChars, opts.maxChunks);
    return {
      chunks: enforced.chunks,
      wasTruncated: wasTruncated || enforced.truncatedByCharLimit,
      pagesIndexed: 0,
      pagesTotal: 0,
    };
  }

  // ═══════════════════════════════════════════════════════════════════════
  // FULL MODE: Add section-based chunks from PDF
  // ═══════════════════════════════════════════════════════════════════════
  if (!fulltext || fulltext.length < 500) {
    // No meaningful fulltext available
    const enforced = enforceCharLimitEx(chunks, opts.maxChars, opts.maxChunks);
    return {
      chunks: enforced.chunks,
      wasTruncated: wasTruncated || enforced.truncatedByCharLimit,
      pagesIndexed: 0,
      pagesTotal: opts.totalPages || 0,
    };
  }

  // Create page estimation context for calibrated page numbers
  // If totalPages is provided (from Zotero.Fulltext.getPages), we use it to
  // calculate actual chars/page for this specific document
  const pageContext = createPageEstimationContext(fulltext.length, opts.totalPages);

  // Try to split into semantic sections
  const sections = splitIntoSemanticSections(fulltext);

  // Track running paragraph index across sections
  let runningParagraphIdx = 0;

  if (sections.methods || sections.findings) {
    // ─────────────────────────────────────────────────────────────────────
    // CHUNK 2+: Methods section(s)
    // Purpose: "How did they do it?"
    // Split into multiple chunks if too large for fast embedding
    // ─────────────────────────────────────────────────────────────────────
    if (sections.methods) {
      const methodChunks = splitTextIntoChunks(
        sections.methods.text,
        titlePrefix,
        opts.maxTokens,
        'methods',
        sections.methods.startOffset,
        runningParagraphIdx,
        pageContext  // Pass calibrated page estimation context
      );
      for (let i = 0; i < methodChunks.length; i++) {
        if (chunks.length >= opts.maxChunks) {
          // There were still method chunks to add when we hit the limit
          if (i < methodChunks.length) wasTruncated = true;
          break;
        }
        chunks.push({
          ...methodChunks[i],
          index: chunks.length,
        });
      }
      // Update running paragraph index
      runningParagraphIdx += sections.methods.text.split(/\n\n+/).length;
    }

    // ─────────────────────────────────────────────────────────────────────
    // CHUNK N+: Findings section(s)
    // Purpose: "What did they find?"
    // ─────────────────────────────────────────────────────────────────────
    if (sections.findings) {
      const findingsChunks = splitTextIntoChunks(
        sections.findings.text,
        titlePrefix,
        opts.maxTokens,
        'findings',
        sections.findings.startOffset,
        runningParagraphIdx,
        pageContext  // Pass calibrated page estimation context
      );
      for (let i = 0; i < findingsChunks.length; i++) {
        if (chunks.length >= opts.maxChunks) {
          if (i < findingsChunks.length) wasTruncated = true;
          break;
        }
        chunks.push({
          ...findingsChunks[i],
          index: chunks.length,
        });
      }
    }
  } else {
    // ─────────────────────────────────────────────────────────────────────
    // FALLBACK: No clear sections found, split content into chunks
    // ─────────────────────────────────────────────────────────────────────
    const contentChunks = splitTextIntoChunks(
      fulltext,
      titlePrefix,
      opts.maxTokens,
      'content',
      0,  // Start at beginning of fulltext
      0,  // Start paragraph index at 0
      pageContext  // Pass calibrated page estimation context
    );
    for (let i = 0; i < contentChunks.length; i++) {
      if (chunks.length >= opts.maxChunks) {
        if (i < contentChunks.length) wasTruncated = true;
        break;
      }
      chunks.push({
        ...contentChunks[i],
        index: chunks.length,
      });
    }
  }

  // Enforce character limit as safety net (token estimates can undercount for dense text)
  const enforced = enforceCharLimitEx(chunks, opts.maxChars, opts.maxChunks);

  // pagesIndexed: count distinct pages reflected in surviving chunks
  const distinctPages = new Set<number>();
  for (const c of enforced.chunks) {
    if (c.pageNumber != null) distinctPages.add(c.pageNumber);
  }

  return {
    chunks: enforced.chunks,
    wasTruncated: wasTruncated || enforced.truncatedByCharLimit,
    pagesIndexed: distinctPages.size,
    pagesTotal: opts.totalPages || 0,
  };
}

/**
 * Chunk a child note's plain text. Unlike chunkDocument*, this produces no
 * summary chunk: the note is body text belonging to an item that already has
 * one. The title is prefixed to every chunk so a note hit still carries the
 * paper it belongs to.
 */
export function chunkNoteText(
  title: string,
  noteText: string,
  options: ChunkOptions = {}
): Chunk[] {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const text = (noteText || '').trim();
  if (!text) return [];

  const chunks = splitTextIntoChunks(text, title, opts.maxTokens, 'note');
  return chunks.slice(0, opts.maxChunks).map((chunk, i) => ({
    ...chunk,
    index: i,
    // splitTextIntoChunks always stamps offsets and an estimated page number,
    // which are meaningful for PDF text and fiction for a note: the estimate
    // climbs one "page" per ~3000 characters of NOTE text. Those values are
    // persisted and consumed — the results table renders "p. 1, ¶1" and a
    // double-click would open the PDF at an unrelated page — so a note chunk
    // carries no location at all and callers fall back to opening the item.
    pageNumber: undefined,
    paragraphIndex: undefined,
    startChar: undefined,
    endChar: undefined,
  }));
}

/**
 * One child note as the chunker sees it: its stable Zotero key and its text
 * already converted from HTML.
 */
export interface NoteSource {
  key: string;
  text: string;
}

/**
 * Chunk each of an item's notes on its own.
 *
 * Joining the notes into one string and chunking that was wrong twice over:
 * the separator between two notes is the same blank line the chunker splits
 * paragraphs on, so unrelated notes ended up sharing a chunk and therefore a
 * vector, and editing any note changed the joined text and forced every note
 * chunk to be re-embedded.
 *
 * `maxChunks` is a per-ITEM budget, so it is enforced here over the combined
 * set rather than per note. `chunkNoteText` keeps its own slice as a bound on
 * the work a single runaway note can cause; it cannot change the result,
 * because a note that alone fills the budget leaves nothing for the rest
 * either way.
 */
export function chunkNotes(
  title: string,
  notes: NoteSource[],
  options: ChunkOptions = {}
): Chunk[] {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const out: Chunk[] = [];

  for (const note of notes || []) {
    if (out.length >= opts.maxChunks) break;
    const noteChunks = chunkNoteText(title, note?.text || '', options);
    for (const chunk of noteChunks) {
      if (out.length >= opts.maxChunks) break;
      out.push({
        ...chunk,
        // Re-based across the combined set: the primary key is
        // (item_pk, chunk_index, model_id), so a repeated index would
        // silently overwrite an earlier note's chunk.
        index: out.length,
        noteKey: note?.key || undefined,
      });
    }
  }

  return out;
}

/**
 * Get chunk options from Zotero preferences
 */
export function getChunkOptionsFromPrefs(Zotero: any): ChunkOptions {
  const maxTokens = Zotero?.Prefs?.get('zotseek.maxTokens', true);
  const maxChunks = Zotero?.Prefs?.get('zotseek.maxChunksPerPaper', true);

  return {
    maxTokens: typeof maxTokens === 'number' ? maxTokens : DEFAULT_OPTIONS.maxTokens,
    maxChunks: typeof maxChunks === 'number' ? maxChunks : DEFAULT_OPTIONS.maxChunks,
    maxChars: DEFAULT_OPTIONS.maxChars,
  };
}

/**
 * Get indexing mode from Zotero preferences
 */
export function getIndexingMode(Zotero: any): IndexingMode {
  const mode = Zotero?.Prefs?.get('zotseek.indexingMode', true);
  return mode === 'full' ? 'full' : 'abstract';
}

// ═══════════════════════════════════════════════════════════════════════════
// PAGE-BY-PAGE CHUNKING (accurate page numbers from PDFWorker)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Input structure for page-by-page text
 */
export interface PageText {
  pageNumber: number;  // 1-based page number
  text: string;        // Text content of this page
}

/**
 * Extract paragraphs from PDF page text
 *
 * Zotero's PDFWorker uses these markers:
 * - \f (form feed, ASCII 12) = page break
 * - \n = paragraph break (detected by pdf-worker's paragraph detection)
 *
 * This function respects these markers for accurate paragraph extraction.
 *
 * In practice PDFWorker never emits a blank line, so strategy 1 does not
 * apply to its output and strategy 2 merges any line that does not end a
 * sentence into the next one (issue #68). Exported for eval scripts only.
 */
export function extractParagraphsFromPage(pageText: string): string[] {
  // Normalize: remove form feeds (page breaks within a page shouldn't exist)
  // and normalize line endings
  const normalized = pageText
    .replace(/\f/g, '\n\n')  // Form feeds become paragraph breaks
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  // Strategy 1: Try splitting on double newlines (clear paragraph markers)
  let paragraphs = normalized
    .split(/\n\n+/)
    .map(p => p.trim())
    .filter(p => p.length > 0);

  // If we got reasonable paragraphs (2+ with decent length), use them
  if (paragraphs.length >= 2 && paragraphs.some(p => p.length > 100)) {
    return paragraphs;
  }

  // Strategy 2: Split on single newlines that look like paragraph breaks
  // Use a simple approach without lookbehind (not supported in all JS engines)
  // Split on newlines, then merge lines that don't end with sentence punctuation
  const lines = normalized.split(/\n/).filter(l => l.trim().length > 0);
  paragraphs = [];
  let currentPara = '';

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (currentPara === '') {
      currentPara = trimmedLine;
    } else {
      // Check if previous line ended with sentence punctuation
      const endsWithPunctuation = /[.!?:"]$/.test(currentPara);
      // Check if this line starts with capital letter or number (new paragraph indicator)
      const startsWithCapital = /^[A-Z0-9]/.test(trimmedLine);

      if (endsWithPunctuation && startsWithCapital && currentPara.length > 80) {
        // Looks like a paragraph break
        paragraphs.push(currentPara);
        currentPara = trimmedLine;
      } else {
        // Continue the same paragraph
        currentPara += ' ' + trimmedLine;
      }
    }
  }
  if (currentPara.trim().length > 0) {
    paragraphs.push(currentPara.trim());
  }

  if (paragraphs.length >= 2) {
    return paragraphs;
  }

  // Strategy 3: Fixed-size sliding window chunking
  // When text has no clear structure, chunk by ~400 characters at sentence boundaries
  const CHUNK_TARGET = 400;
  const chunks: string[] = [];
  let remaining = normalized.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim();

  while (remaining.length > 0) {
    if (remaining.length <= CHUNK_TARGET * 1.3) {
      chunks.push(remaining);
      break;
    }

    // Find a sentence boundary near the target
    const searchEnd = Math.min(remaining.length, CHUNK_TARGET * 1.5);
    const searchText = remaining.substring(0, searchEnd);

    // Look for sentence end closest to target
    let bestSplit = -1;
    let match;
    // CJK terminators are not followed by a space, so they stand on their own.
    const sentenceEndRegex = /[.!?]\s+|[。！？．]/g;
    while ((match = sentenceEndRegex.exec(searchText)) !== null) {
      const pos = match.index + match[0].length;
      if (pos >= CHUNK_TARGET * 0.7) {
        bestSplit = pos;
        break;
      }
      bestSplit = pos;
    }

    if (bestSplit > 0) {
      chunks.push(remaining.substring(0, bestSplit).trim());
      remaining = remaining.substring(bestSplit).trim();
    } else {
      const spacePos = remaining.lastIndexOf(' ', CHUNK_TARGET);
      if (spacePos > CHUNK_TARGET * 0.5) {
        chunks.push(remaining.substring(0, spacePos).trim());
        remaining = remaining.substring(spacePos).trim();
      } else {
        chunks.push(remaining.substring(0, CHUNK_TARGET).trim());
        remaining = remaining.substring(CHUNK_TARGET).trim();
      }
    }
  }

  return chunks;
}

/**
 * Chunk document using paragraph-level granularity with exact page numbers
 * Each paragraph becomes its own chunk for maximum precision
 *
 * @param title - Paper title
 * @param abstract - Paper abstract
 * @param pages - Array of {pageNumber, text} from PDFWorker
 * @param mode - 'abstract' or 'full'
 * @param options - Chunking options
 */
export function chunkDocumentWithPages(
  title: string,
  abstract: string | null,
  pages: PageText[] | null,
  mode: IndexingMode,
  options: ChunkOptions = {}
): Chunk[] {
  return chunkDocumentWithPagesEx(title, abstract, pages, mode, options).chunks;
}

/**
 * Extended version of chunkDocumentWithPages that also reports whether the
 * chunk limit was hit (so the caller can warn the user about partial indexing).
 */
export function chunkDocumentWithPagesEx(
  title: string,
  abstract: string | null,
  pages: PageText[] | null,
  mode: IndexingMode,
  options: ChunkOptions = {}
): ChunkResult {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const chunks: Chunk[] = [];
  let wasTruncated = false;
  const totalPagesAvailable = pages ? pages.length : 0;

  // Prepare title prefix (shorter for paragraph chunks)
  const titlePrefix = title.length > 200
    ? title.substring(0, 200) + '...'
    : title;

  const titleTokens = estimateTokens(titlePrefix) + 5;

  // ═══════════════════════════════════════════════════════════════════════
  // CHUNK 1: Summary (always included)
  // ═══════════════════════════════════════════════════════════════════════
  const summaryText = abstract && abstract.length > 50
    ? `${titlePrefix}\n\n${abstract}`
    : titlePrefix;

  chunks.push({
    index: 0,
    text: summaryText,
    type: 'summary',
    tokenCount: estimateTokens(summaryText),
    pageNumber: 1,  // Abstracts are typically on page 1
    paragraphIndex: 0,
  });

  // For abstract mode, we're done
  if (mode === 'abstract') {
    const enforced = enforceCharLimitEx(chunks, opts.maxChars, opts.maxChunks);
    return {
      chunks: enforced.chunks,
      wasTruncated: wasTruncated || enforced.truncatedByCharLimit,
      pagesIndexed: 0,
      pagesTotal: 0,
    };
  }

  // ═══════════════════════════════════════════════════════════════════════
  // FULL MODE: Create PARAGRAPH-LEVEL chunks with exact page numbers
  // Each meaningful paragraph gets its own embedding for precise retrieval
  // ═══════════════════════════════════════════════════════════════════════
  if (!pages || pages.length === 0) {
    const enforced = enforceCharLimitEx(chunks, opts.maxChars, opts.maxChunks);
    return {
      chunks: enforced.chunks,
      wasTruncated: wasTruncated || enforced.truncatedByCharLimit,
      pagesIndexed: 0,
      pagesTotal: totalPagesAvailable,
    };
  }

  // Minimum text to be indexed (lowered to capture more content)
  const MIN_PARA_LENGTH = 50;   // ~10 words minimum
  const MIN_PARA_TOKENS = 15;   // Very short segments can still be useful

  // Classify text section based on content patterns
  const classifySection = (text: string): 'methods' | 'findings' | 'content' => {
    const lowerText = text.toLowerCase();
    if (/\b(results?|findings?|discussion|conclusion|analysis|implications)\b/i.test(lowerText.substring(0, 100))) {
      return 'findings';
    }
    if (/\b(method|approach|data|study|sample|participants?|procedure|design)\b/i.test(lowerText.substring(0, 100))) {
      return 'methods';
    }
    return 'content';
  };

  // From a references header on, the rest of the document is the references
  // region (issue #68). The header is found on the page's raw lines, because
  // extractParagraphsFromPage merges it into its neighbours, and the one
  // paragraph that holds it is split there. Inside the region only reference
  // blocks are dropped, so appendices and later chapters are still indexed;
  // outside it only numbered entries with an author and a year are, so cited
  // sentences and numbered lists in the body are kept. Every other paragraph
  // keeps its exact text, which the content hash and embedding reuse rely on.
  let inReferencesRegion = false;

  // Process each page and extract paragraphs using robust extraction
  for (const page of pages) {
    if (chunks.length >= opts.maxChunks) {
      wasTruncated = true;
      break;
    }

    const header = inReferencesRegion ? null : findReferencesHeader(page.text);

    // Skip pages with very little text (a short page can still open the region)
    if (page.text.trim().length < 100) {
      if (header) inReferencesRegion = true;
      continue;
    }

    // Use robust paragraph extraction
    let paragraphs = extractParagraphsFromPage(page.text);
    let regionStart = inReferencesRegion ? 0 : paragraphs.length;
    if (header) {
      ({ paragraphs, regionStart } = splitAtReferencesHeader(paragraphs, header));
    }

    let paragraphIdx = 0;
    for (let i = 0; i < paragraphs.length; i++) {
      const para = paragraphs[i];
      if (chunks.length >= opts.maxChunks) {
        wasTruncated = true;
        break;
      }

      const isReference = i >= regionStart ? isReferenceBlock(para) : startsWithNumberedEntry(para);
      if (isReference) {
        paragraphIdx++;
        continue;
      }

      // Skip too short paragraphs
      if (para.length < MIN_PARA_LENGTH) {
        paragraphIdx++;
        continue;
      }

      const paraTokens = estimateTokens(para);

      // Skip very short paragraphs by token count
      if (paraTokens < MIN_PARA_TOKENS) {
        paragraphIdx++;
        continue;
      }

      // Split oversized paragraphs into multiple chunks by sentences (fixes #20)
      // Instead of truncating and losing content, we split at sentence boundaries
      if (paraTokens > opts.maxTokens - titleTokens) {
        const availableTokens = opts.maxTokens - titleTokens;
        const sentences = splitIntoSentences(para);
        let currentText = '';
        let currentTokens = 0;

        for (const sentence of sentences) {
          const sentTokens = estimateTokens(sentence);

          if (currentTokens + sentTokens > availableTokens && currentText.trim()) {
            // Flush current chunk
            if (chunks.length >= opts.maxChunks) {
              wasTruncated = true;
              break;
            }
            const sectionType = classifySection(currentText);
            chunks.push({
              index: chunks.length,
              text: `${titlePrefix}\n\n${currentText.trim()}`,
              type: sectionType,
              tokenCount: currentTokens + titleTokens,
              pageNumber: page.pageNumber,
              paragraphIndex: paragraphIdx,
            });
            currentText = sentence;
            currentTokens = sentTokens;
          } else {
            currentText += sentence;
            currentTokens += sentTokens;
          }
        }

        // Flush remaining text
        if (currentText.trim()) {
          if (chunks.length < opts.maxChunks) {
            const sectionType = classifySection(currentText);
            chunks.push({
              index: chunks.length,
              text: `${titlePrefix}\n\n${currentText.trim()}`,
              type: sectionType,
              tokenCount: currentTokens + titleTokens,
              pageNumber: page.pageNumber,
              paragraphIndex: paragraphIdx,
            });
          } else {
            // Had content to flush but no room - this is truncation
            wasTruncated = true;
          }
        }
      } else {
        // Normal-sized paragraph: one chunk
        const sectionType = classifySection(para);
        chunks.push({
          index: chunks.length,
          text: `${titlePrefix}\n\n${para}`,
          type: sectionType,
          tokenCount: paraTokens + titleTokens,
          pageNumber: page.pageNumber,
          paragraphIndex: paragraphIdx,
        });
      }

      paragraphIdx++;
    }

    // A header the split could not place opens the region from the next page
    if (header) inReferencesRegion = true;
  }

  // Enforce character limit as safety net (token estimates can undercount for dense text)
  const enforced = enforceCharLimitEx(chunks, opts.maxChars, opts.maxChunks);

  // pagesIndexed: count distinct pages reflected in surviving chunks (excluding summary on p.1)
  const distinctPages = new Set<number>();
  for (const c of enforced.chunks) {
    if (c.type !== 'summary' && c.pageNumber != null) distinctPages.add(c.pageNumber);
  }

  return {
    chunks: enforced.chunks,
    wasTruncated: wasTruncated || enforced.truncatedByCharLimit,
    pagesIndexed: distinctPages.size,
    pagesTotal: totalPagesAvailable,
  };
}
