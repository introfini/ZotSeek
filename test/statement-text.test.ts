import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bestSentence, contentWords, displaySentences, hasCjk, looksLikeStatement, matchedText,
} from '../src/utils/statement-text';

test('author, year and short title queries are left to Zotero', () => {
  for (const q of ['', 'smith', 'smith 2020', 'Smith and Jones 2020', 'deep learning', 'retrieval augmented generation']) {
    assert.equal(looksLikeStatement(q), false, q);
  }
});

test('a sentence is a statement, in spaced and unspaced scripts', () => {
  assert.equal(looksLikeStatement('retrieval improves factual accuracy of language models'), true);
  assert.equal(looksLikeStatement('A recuperação de documentos reduz as alucinações dos modelos'), true);
  assert.equal(looksLikeStatement('检索增强生成可以减少幻觉'), true);
});

test('the sentence sharing most words with the query is chosen, without the title', () => {
  const chunk = 'My Paper. We describe the corpus we collected. Retrieval reduces hallucination in language models. Thanks to all reviewers involved.';
  assert.equal(bestSentence(chunk, 'retrieval reduces hallucination', 'My Paper'), 'Retrieval reduces hallucination in language models.');
});

test('with no shared word the start of the chunk is shown', () => {
  assert.equal(bestSentence('We describe the corpus we collected. Another sentence follows here.', 'alucinações'), 'We describe the corpus we collected.');
});

test('a sentence is never cut at an abbreviation', () => {
  assert.deepEqual(displaySentences('Results agree with Smith et al. (2020) on every task. A second sentence follows here.'),
    ['Results agree with Smith et al. (2020) on every task.', 'A second sentence follows here.']);
  assert.deepEqual(displaySentences('The method of J. R. Firth was applied to the corpus. It worked well, e.g. on short texts.'),
    ['The method of J. R. Firth was applied to the corpus.', 'It worked well, e.g. on short texts.']);
});

test('a word ending in an accented letter and a letter is not an initial', () => {
  for (const end of ['não.', 'informação.']) {
    const first = `Esta abordagem melhora a ${end}`;
    const second = 'A segunda frase vem logo a seguir.';
    assert.deepEqual(displaySentences(`${first} ${second}`), [first, second], end);
  }
});

test('numbers alone do not make a statement', () => assert.equal(looksLikeStatement('10 20 30 40 50'), false));

test('an empty passage gives an empty sentence', () => assert.equal(bestSentence('', 'any words at all here'), ''));

test('matched text drops the leading title and collapses spaces', () => {
  assert.equal(matchedText('my paper: First line.\n\nSecond   line.', 'My Paper'), 'First line. Second line.');
});

test('content words and CJK detection, on repeated calls', () => {
  assert.deepEqual(contentWords('The Models, of 2020!'), ['models', '2020']);
  assert.equal(hasCjk('幻觉'), true);
  assert.equal(hasCjk('幻觉'), true);
  assert.equal(hasCjk('hallucination'), false);
});
