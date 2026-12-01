/**
 * References-section detection for the page-aware chunker (issue #68).
 *
 * Zotero's PDFWorker returns one paragraph per line, separated by a single
 * newline, so the "References" header is a line of its own in the raw page
 * text but gets merged into its neighbours by extractParagraphsFromPage. These
 * tests pin the pieces that find the header on the raw lines, locate it again
 * inside the merged paragraph, and decide which paragraphs are reference
 * entries inside and outside the references region.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  isReferencesHeaderLine, findReferencesHeader, splitAtReferencesHeader,
  startsWithNumberedEntry, isReferenceBlock,
} from '../src/utils/references';

describe('isReferencesHeaderLine', () => {
  for (const h of ['References', 'REFERENCES', 'Reference', 'References and Notes', 'Bibliography',
    'Works Cited', 'Literature Cited', '7. References', '7 References', 'References:',
    'Références', 'RÉFÉRENCES', 'Bibliographie', 'Referências', 'Bibliografia',
    'Referencias', 'Bibliografía', 'Literatur', 'Literaturverzeichnis']) {
    test(`matches "${h}"`, () => assert.equal(isReferencesHeaderLine(h), true));
  }
  for (const l of ['References to prior work are rare.', 'See the references below',
    'Citation: Smith J (2020)', 'Reference manager', '']) {
    test(`rejects "${l}"`, () => assert.equal(isReferencesHeaderLine(l), false));
  }
});

describe('findReferencesHeader', () => {
  test('returns the trimmed header line and the raw line before it', () => {
    const text = 'Body text that ends.\nConflicts of Interest: none declared\n  References  \nAdvani S (2020) Title. J 1:2–3';
    assert.deepEqual(findReferencesHeader(text), { line: 'References', previousLine: 'Conflicts of Interest: none declared' });
  });

  test('previousLine is null when the header is the first line', () => {
    assert.deepEqual(findReferencesHeader('References\nAdvani S (2020)'), { line: 'References', previousLine: null });
  });

  test('handles \\r\\n line endings', () => {
    assert.equal(findReferencesHeader('Body.\r\nReferences\r\nAdvani S (2020)')?.line, 'References');
  });

  test('returns null without a header line', () => {
    assert.equal(findReferencesHeader('Body text.\nMore body text.'), null);
  });
});

describe('splitAtReferencesHeader', () => {
  const h = (line: string, previousLine: string | null) => ({ line, previousLine });

  test('a header alone is removed and the region starts after it', () => {
    assert.deepEqual(
      splitAtReferencesHeader(['Body paragraph one.', 'References', 'Smith J (2020) T.'], h('References', 'Body paragraph one.')),
      { paragraphs: ['Body paragraph one.', 'Smith J (2020) T.'], regionStart: 1 });
  });

  test('a header that starts a merged paragraph', () => {
    assert.deepEqual(
      splitAtReferencesHeader(['Body.', 'References Advani S (2020) T.'], h('References', 'Body.')),
      { paragraphs: ['Body.', 'Advani S (2020) T.'], regionStart: 1 });
  });

  test('a header in the middle of a merged paragraph splits it, other paragraphs untouched', () => {
    assert.deepEqual(
      splitAtReferencesHeader(['Body.', 'Conflicts of Interest: none declared References 1. Luo, X.S. (2020) T.'],
        h('References', 'Conflicts of Interest: none declared')),
      { paragraphs: ['Body.', 'Conflicts of Interest: none declared', '1. Luo, X.S. (2020) T.'], regionStart: 2 });
  });

  test('matches the header case-sensitively at word boundaries', () => {
    assert.deepEqual(
      splitAtReferencesHeader(['See the references chapter.', 'REFERENCES Smith J (2020) T.'], h('REFERENCES', 'See the references chapter.')),
      { paragraphs: ['See the references chapter.', 'Smith J (2020) T.'], regionStart: 1 });
  });

  test('splits at the occurrence that follows the previous raw line', () => {
    const p = 'Body ends. References were checked twice by two raters Data availability: on request References Advani S (2020) T.';
    assert.deepEqual(
      splitAtReferencesHeader([p], h('References', 'Data availability: on request')),
      { paragraphs: ['Body ends. References were checked twice by two raters Data availability: on request', 'Advani S (2020) T.'], regionStart: 1 });
  });

  // Final review: the header word opening an earlier body paragraph must not
  // be taken for the header, or that paragraph's text changes.
  test('skips an earlier paragraph that opens with the header word', () => {
    const p0 = 'Two reviewers screened all records independently and resolved disagreements by discussion with a third reviewer.';
    const p1 = 'References were checked twice by two raters, and any duplicate entries were removed before the analysis began.';
    const p2 = 'Data availability: on request References Advani S, Lee K (2020) Title of the work. J Name 1:2–3';
    assert.deepEqual(
      splitAtReferencesHeader([p0, p1, p2], h('References', 'Data availability: on request')),
      { paragraphs: [p0, p1, 'Data availability: on request', 'Advani S, Lee K (2020) Title of the work. J Name 1:2–3'], regionStart: 3 });
  });

  test('skips the header word at the start of the paragraph that holds the real header', () => {
    const p = 'References were checked twice by two raters Data availability: on request References Advani S (2020) T.';
    assert.deepEqual(
      splitAtReferencesHeader([p], h('References', 'Data availability: on request')),
      { paragraphs: ['References were checked twice by two raters Data availability: on request', 'Advani S (2020) T.'], regionStart: 1 });
  });

  test('an occurrence the previous line does not confirm opens the region on the next page instead', () => {
    assert.deepEqual(
      splitAtReferencesHeader(['Body.', 'References were checked.'], h('References', 'Some other line')),
      { paragraphs: ['Body.', 'References were checked.'], regionStart: 2 });
  });

  test('finds a header with inner whitespace in sliding-window text, where runs are collapsed', () => {
    assert.deepEqual(
      splitAtReferencesHeader(['Body text ends here. Works Cited Smith J (2020) T.'], h('Works  Cited', 'Body  text ends here.')),
      { paragraphs: ['Body text ends here.', 'Smith J (2020) T.'], regionStart: 1 });
  });

  test('header not found: paragraphs unchanged, region starts after the page', () => {
    assert.deepEqual(splitAtReferencesHeader(['a', 'b'], h('References', null)), { paragraphs: ['a', 'b'], regionStart: 2 });
  });
});

describe('startsWithNumberedEntry (outside the references region)', () => {
  for (const e of [
    '1. Luo, X.S.; Yu, S.; Zhu, Y. Title of the work. J. Name 2020, 12, 1–10.',
    '[12] Smith, J. A. Title of the work. Journal 2019.',
    '3. Hotez PJ, Kamath A. Neglected tropical diseases. PLoS Negl Trop Dis. 2009;3(8):e412.',
    '22. Jiang, M. et al. Investigating data contamination. In Proc. 2024 Conf.',
  ]) {
    test(`entry: ${e.slice(0, 30)}`, () => assert.equal(startsWithNumberedEntry(e), true));
  }
  for (const b of [
    '1. For PRISMA to work well, it should build on a protocol that describes the rationale (Moher 2015).',
    '6. Significant publication bias is likely, with only positive results being published (2019).',
    '2. Methods We recruited 40 participants in 2019.',
    'Smith, J. A. (2021) showed that retrieval improves recall in long documents.',
    // Entry shape but no year in the first 300 characters.
    '1. Asai A, Min S. Retrieval-based language models.',
  ]) {
    test(`body: ${b.slice(0, 30)}`, () => assert.equal(startsWithNumberedEntry(b), false));
  }
});

describe('isReferenceBlock (inside the references region)', () => {
  test('a merged block of author-year entries', () => assert.equal(isReferenceBlock(
    'Roberts NA, Beer JS, Werner KH (2004) The impact of orbital prefrontal cortex damage on emotional activation. Cogn Affect Behav Neurosci 4:307–316 Rudy JW, Biedenkapp JC (2005) Prefrontal cortex and memory. Learn Mem 12:445–446'), true));

  test('a continuation fragment without an entry head', () => assert.equal(isReferenceBlock(
    'Neurosci Biobehav Rev 25:675–685 Rudy JW, Biedenkapp JC (2005) Prefrontal cortex and memory. Learn Mem 12:445–446'), true));

  test('a single APA entry', () => assert.equal(isReferenceBlock(
    'Altmann, E. M., & Gray, W. D. (2008). An integrated model of cognitive control in task switching. Psychological Review, 115(3), 602–639. https://doi.org/10.1037/0033-295X.115.3.602'), true));

  // The three shapes that leaked on real PDFWorker text (invented entries):
  // the page's running header glued in front of the first entry, an IEEE
  // block with initials before surnames, and a block that starts mid-entry.
  test('entries behind a running page header', () => assert.equal(isReferenceBlock(
    'J. Soc. Sci. 2025, 15, 873 16 of 20 Almeida, R., Novak, J., & Ferreira, P. (2023). Leadership with machine learning: a review. Journal of Management Studies, 12(3), 44–61. Costa, D. (1995). Emotional work. Northern Press. Duarte, M., & Silva, T. (2004). What makes a team? Business Review, 82(1), 82–91.'), true));

  test('an IEEE block with initials before surnames', () => assert.equal(isReferenceBlock(
    '56 IEEE TRANSACTIONS ON SOMETHING, VOL. 26, NO. 1, JANUARY 2025 [18] S. E. Moreno, D. Su, and X.-Y. Lu, “Impacts of cooperative control on traffic,” Transp. Res. Rec., vol. 2324, no. 1, pp. 63–70, 2012. [19] K. Tanaka and L. Weber, “Anomaly detection in vehicle networks,” IEEE Access, vol. 7, pp. 1–15, 2019.'), true));

  test('a block that starts in the middle of an entry', () => assert.equal(isReferenceBlock(
    'Internet Res. 2014, 16, e121. [CrossRef] 21. Kovac, I.; Jansen, N.W.H.; Van Dijk, L.G.P.M.; Berg, R. Structured early consultation with the occupational physician. J. Occup. Rehabil. 2008, 18, 79–86. [CrossRef] 22. Pereira, K.I.; Van Der Beek, A.J. Worksite health promotion. Occup. Environ. Med. 2004, 61, 275–279.'), true));

  // A sequence listing (ACGT...) or base64 in a supplementary PDF is one long
  // run of letters with capitals. An unanchored author pattern restarted at
  // every capital and backtracked over the rest of the run: 2.3 s for 40,000
  // characters in V8, quadratic, on Zotero's main thread (compare #57).
  test('stays fast on a long run of capital letters', () => {
    const t0 = Date.now();
    isReferenceBlock('ACGT'.repeat(10000));
    startsWithNumberedEntry('1. ' + 'ACGT'.repeat(10000));
    assert.ok(Date.now() - t0 < 200, `took ${Date.now() - t0} ms`);
  });

  // Final review: a heading word followed by one capital and a full stop
  // ("Appendix A.", "Part I.", "In E. coli") is not an author entry, even
  // when a year follows.
  for (const p of [
    'Appendix A. Interview protocol The interviews were conducted between March and June 2021 in three clinics, and each lasted about forty minutes.',
    'In E. coli, the 2018 strain showed the same resistance profile as the reference isolates collected in the previous decade.',
    'Part I. Foundations of retrieval, first published in 2020, covers indexing, ranking and evaluation in some depth, with worked examples drawn from library catalogues and a closing chapter on user studies.',
  ]) {
    test(`a dated opening is not an entry: ${p.slice(0, 24)}`, () => assert.equal(isReferenceBlock(p), false));
  }

  test('appendix prose', () => assert.equal(isReferenceBlock(
    'Appendix A. Interview protocol. Participants were asked to describe how they search their libraries, which tools they use and how often they return to papers they have already read.'), false));

  test('prose with a single citation', () => assert.equal(isReferenceBlock(
    'Retrieval quality depends on chunk size, as Smith (2021). Later work extends this to multilingual corpora and finds the same pattern across languages, disciplines and document lengths, with smaller effects in short texts.'), false));
});
