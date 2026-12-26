import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bestSentence, contentWords, displaySentences, hasCjk, holdsTerm, isTerm, isWorthSearching, looksLikeStatement, matchedText,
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

test('a sentence is never cut inside a number', () => {
  const chunk = 'We used version 2.5 of the tool on all data. The effect was significant (p < 0.05) in both groups.';
  assert.deepEqual(displaySentences(chunk),
    ['We used version 2.5 of the tool on all data.', 'The effect was significant (p < 0.05) in both groups.']);
  assert.equal(bestSentence(chunk, 'version of the tool'), 'We used version 2.5 of the tool on all data.');
});

test('a decimal without a leading zero stays whole', () => {
  for (const sentence of [
    'The effect was significant (p < .05) in all of the groups tested.',
    'The two measures correlated strongly, r = .43 in the sample.',
    'The difference held in the second study, p<.001 throughout.',
  ]) {
    assert.deepEqual(displaySentences(`${sentence} A second sentence follows here.`),
      [sentence, 'A second sentence follows here.']);
  }
});

test('a web address stays whole', () => {
  assert.deepEqual(displaySentences('The code is at www.example.org/tools/readme.md for everyone. A second sentence follows here.'),
    ['The code is at www.example.org/tools/readme.md for everyone.', 'A second sentence follows here.']);
});

test('a lost space or a citation number after a full stop still ends the sentence', () => {
  assert.deepEqual(displaySentences('This is a limit of the model.The next section explains why.'),
    ['This is a limit of the model.', 'The next section explains why.']);
  assert.deepEqual(displaySentences('This is a limit of the model.12 The next section explains why.'),
    ['This is a limit of the model.', '12 The next section explains why.']);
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

test('the name of a concept is worth searching for, an author and year is not', () => {
  for (const q of ['white box paradox', 'algorithm aversion', 'levels of automation', 'AI ethics', 'trust in AI', 'IT governance', 'US healthcare', 'a whole sentence about language models']) {
    assert.equal(isWorthSearching(q), true, q);
  }
  for (const q of ['', 'smith', 'paradox', 'smith 2020', 'Smith and Jones 2020', 'smith, jones (1998)', 'the of', 'industry 4.0', 'smith et al', 'de la cruz']) {
    assert.equal(isWorthSearching(q), false, q);
  }
});

test('a term is held by a passage with all its words in one sentence', () => {
  const inOne = 'We begin with the data. This is known as the white-box paradox in the literature.';
  assert.equal(holdsTerm(inOne, 'white box paradox'), true);
  assert.equal(holdsTerm(inOne, 'White Box Paradoxes'), true);
  assert.equal(holdsTerm('The box was white in all of the trials. This is a paradox of the design.', 'white box paradox'), false);
});

test('a term is found in the plural, the possessive and with small words between', () => {
  assert.equal(holdsTerm('These are boundary objects between the two teams.', 'boundary object'), true);
  assert.equal(holdsTerm("This is an instance of Goodhart's law in practice.", 'goodhart law'), true);
  assert.equal(holdsTerm('The level of automation was set by the operator.', 'levels of automation'), true);
});

test('a plural is found by the singular and the other way round', () => {
  for (const [term, words] of [
    ['case study', 'case studies'], ['cognitive biases', 'cognitive bias'], ['trust response', 'trust responses'],
    ['bias analyses', 'bias analysis'], ['white box', 'white boxes'],
  ]) {
    assert.equal(holdsTerm(`We looked at ${words} in this work.`, term), true, term);
  }
  assert.equal(holdsTerm('The interaction of internal states was measured.', 'international interact'), false);
});

test('every word of a term has to be there, those of two letters too', () => {
  assert.equal(holdsTerm('Trust in artificial agents is hard to build.', 'AI trust'), false);
  assert.equal(holdsTerm('Trust in AI is hard to build among doctors.', 'AI trust'), true);
});

test('a term is told by its words, not by its small ones', () => {
  for (const q of ['white box paradox', 'the white box paradox', 'trust and human reliance', 'trust in AI', 'IT governance',
    'human-AI trust calibration', 'human-in-the-loop machine learning']) {
    assert.equal(isTerm(q), true, q);
  }
  for (const q of ['paradox', 'Smith Jones Brown 2020', 'Smith, Jones, and Brown, 2020', 'retrieval improves accuracy of language models', '检索增强生成可以减少幻觉']) {
    assert.equal(isTerm(q), false, q);
  }
});

test('a text with no words to look for is held by nothing', () => {
  assert.equal(holdsTerm('Any sentence that is long enough to show.', 'of the'), false);
});
