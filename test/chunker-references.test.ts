/**
 * References handling in chunkDocumentWithPagesEx, on page text shaped the way
 * Zotero's PDFWorker returns it (issue #68).
 *
 * PDFWorker puts one paragraph per line, separated by a single newline, never
 * a blank line (measured on 30 real PDFs). That shape sends
 * extractParagraphsFromPage to its line-merging strategy, which glues a short
 * "References" line to its neighbours, so the old exact-match header test
 * never fired: reference lists were filtered only by citation patterns that
 * also ran on body text, and when the header was found (blank-line text) the
 * page loop stopped and everything after the references was lost.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { chunkDocumentWithPagesEx } from '../src/utils/chunker';

type Page = { pageNumber: number; text: string };

const page = (pageNumber: number, lines: string[]): Page => ({ pageNumber, text: lines.join('\n') });
const body = (tag: string) =>
  `${tag} examines how researchers retrieve passages from long documents. The study compares keyword and semantic search across several personal libraries and reports consistent gains in recall.`;
const ENTRIES = [
  'Altmann EM, Gray WD (2008) An integrated model of cognitive control in task switching. Psychol Rev 115:602–639',
  'Roberts NA, Beer JS, Werner KH (2004) The impact of orbital prefrontal cortex damage on emotional activation. Cogn Affect Behav Neurosci 4:307–316',
  'Rudy JW, Biedenkapp JC, O’Reilly RC (2005) Prefrontal cortex and the organization of recent and remote memories. Learn Mem 12:445–446',
];
const APPENDIX = page(3, ['Appendix A. Interview protocol', body('APPENDIX')]);
const ENTRY_TEXT = 'integrated model of cognitive control';
const CITED = 'GAMMA shows that retrieval quality depends on chunk size, as Smith (2021). Later work extends this to multilingual corpora and finds the same pattern across languages and disciplines.';

const run = (pages: Page[]) => chunkDocumentWithPagesEx('T', null, pages, 'full', { maxChunks: 1000 });
const indexed = (pages: Page[]) => run(pages).chunks.map((c) => c.text).join('\n');

describe('references in PDFWorker-shaped pages', () => {
  test('excludes the entries after a header that starts a merged paragraph', () => {
    const t = indexed([page(1, [body('ALPHA')]), page(2, [body('BETA'), 'References', ...ENTRIES])]);
    assert.ok(t.includes('BETA examines'));
    assert.ok(!t.includes(ENTRY_TEXT));
  });

  test('excludes the entries after a header merged with back matter', () => {
    const t = indexed([page(1, [body('ALPHA')]), page(2, [body('BETA'), 'Conflicts of Interest: none declared', 'References', ...ENTRIES])]);
    assert.ok(t.includes('BETA examines'));
    assert.ok(!t.includes(ENTRY_TEXT));
  });

  test('indexes the pages after the references', () => {
    const r = run([page(1, [body('ALPHA')]), page(2, [body('BETA'), 'References', ...ENTRIES]), APPENDIX]);
    assert.ok(r.chunks.some((c) => c.pageNumber === 3 && c.text.includes('APPENDIX examines')));
  });

  test('indexes the pages after the references in blank-line page text too', () => {
    const p2: Page = { pageNumber: 2, text: [body('BETA'), 'References', ...ENTRIES].join('\n\n') };
    const r = run([page(1, [body('ALPHA')]), p2, APPENDIX]);
    assert.ok(r.chunks.some((c) => c.pageNumber === 3 && c.text.includes('APPENDIX examines')));
    assert.ok(!r.chunks.some((c) => c.text.includes(ENTRY_TEXT)));
  });

  test('a French header starts the region', () => {
    const t = indexed([page(1, [body('ALPHA')]), page(2, [body('BETA'), 'Références', ...ENTRIES]), APPENDIX]);
    assert.ok(!t.includes(ENTRY_TEXT));
    assert.ok(t.includes('APPENDIX examines'));
  });

  test('a header on the last line of a page excludes the entries on the next page', () => {
    const t = indexed([page(1, [body('ALPHA')]), page(2, [body('BETA'), 'References']), page(3, ENTRIES)]);
    assert.ok(t.includes('BETA examines'));
    assert.ok(!t.includes(ENTRY_TEXT));
  });

  test('a running "References" header on a later page leaves its paragraph whole', () => {
    const t = indexed([page(1, [body('ALPHA')]), page(2, [body('BETA'), 'References', ...ENTRIES]), page(3, ['References', body('LATE')])]);
    assert.ok(t.includes('References LATE examines'));
  });

  test('a body paragraph opening with "References" keeps its text', () => {
    const p1 = 'References were checked twice by two raters, and any duplicate entries were removed before the analysis began.';
    const t = indexed([page(1, [body('ALPHA')]), page(2, [
      'Two reviewers screened all records independently and resolved disagreements by discussion with a third reviewer.',
      p1, 'Data availability: on request', 'References', 'Advani S, Lee K (2020) Title of the work. J Name 1:2–3',
    ])]);
    assert.ok(t.includes(p1));
    assert.ok(!t.includes('Title of the work'));
  });

  test('indexes an appendix that opens with a dated sentence', () => {
    const dated = page(3, ['Appendix A. Interview protocol', 'The interviews were conducted between March and June 2021 in three clinics, and each lasted about forty minutes.']);
    const t = indexed([page(1, [body('ALPHA')]), page(2, [body('BETA'), 'References', ...ENTRIES]), dated]);
    assert.ok(t.includes('The interviews were conducted'));
  });

  test('a contents line reading "References" does not drop sparse-citation prose after it', () => {
    const t = indexed([page(1, ['Contents', 'Introduction 1', 'Methods 4', 'References']), page(2, [body('ALPHA'), CITED])]);
    assert.ok(t.includes('ALPHA examines'));
    assert.ok(t.includes('GAMMA shows'));
  });
});

describe('body text outside the references region', () => {
  test('keeps a paragraph that contains a single "(2021)."', () => {
    assert.ok(indexed([page(1, [body('ALPHA'), CITED])]).includes('GAMMA shows'));
  });

  test('keeps a numbered list item', () => {
    const item = '1. For PRISMA to work well, it should build on a protocol that describes the rationale, hypothesis and planned methods of the review before the search starts.';
    assert.ok(indexed([page(1, [body('ALPHA'), item])]).includes('For PRISMA to work well'));
  });

  test('keeps a paragraph that opens like an author-year citation', () => {
    const p = 'Smith, J. A. (2021) showed that semantic retrieval improves recall in long documents, and later replications in other disciplines confirmed the effect with larger samples.';
    assert.ok(indexed([page(1, [body('ALPHA'), p])]).includes('semantic retrieval improves recall'));
  });

  test('drops a header-less numbered reference list', () => {
    const t = indexed([page(1, [body('ALPHA')]), page(2, [
      '1. Asai, A., Min, S., Zhong, Z. & Chen, D. Retrieval-based language models and applications. In Proc. 61st Annual Meeting 41–46 (2023).',
      '2. Jiang, M. et al. Investigating data contamination for pre-training language models. In Proc. 2024 Conf. 112–130 (2024).',
    ])]);
    assert.ok(!t.includes('Retrieval-based language models'));
  });

  test('indexes a document without references in full', () => {
    const r = run([page(1, [body('ALPHA'), body('BETA')]), page(2, [body('GAMMA')]), page(3, [body('DELTA')])]);
    for (const tag of ['ALPHA', 'BETA', 'GAMMA', 'DELTA']) {
      assert.ok(r.chunks.some((c) => c.text.includes(`${tag} examines`)), tag);
    }
    assert.equal(r.chunks.length, 5); // summary + 4 paragraphs
  });
});
