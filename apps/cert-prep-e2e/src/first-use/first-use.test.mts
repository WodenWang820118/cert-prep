import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { alsoWorthKnowing, closingLine, seriousProblems, type CaseOutcome } from './case-problems.mts';
import { grainPicture, pdfWithPassword, rc4 } from './broken-files.mts';
import { countsOf, deniesQuestions, findingsOf, recognizedLines, saysSuccess } from './comparison-report.mts';
import { compare, matchQuestions, passageState, printedChoiceOf, withoutCopies, withoutLabels, type ShownQuestion, type StoredQuestion } from './comparison.mts';
import { runEach, runEvenAfterFailure } from './in-turn.mts';
import { generationResult } from './learner.mts';
import { certificationPaper, choiceColumns, headedPages } from './papers.mts';
import { withoutDates } from './printer.mts';
import { foundInOrder, recordingResult, type RecordingResult } from './recording.mts';
import { seededRandom } from './seeded-random.mts';
import { chooser } from './run-case.mts';
import { importWithoutBrowser } from './service-import.mts';
import { storedQuestion } from './stored-questions.mts';
import { truthOf } from './test-files.mts';
import { comparable, containedShare, wrongShare } from './text-distance.mts';
import type { Truth, TruthQuestion } from './truth.mts';

const PASSAGE = '丘の下の公園にある池は、この夏から水が白く濁っている。原因は、底に積もった落ち葉と、来園者が魚へ与える餌である。';
const OTHER_PASSAGE = '団地の集会所に、梯子と芝刈り機を共有する棚が置かれた。借りる人は名簿に名前を書き、夕方までに戻す。';

function printed(number: number, change: Partial<TruthQuestion> = {}): TruthQuestion {
  return {
    file: 'paper.pdf',
    section: '9',
    number,
    page: 3,
    group: null,
    passageId: null,
    stem: `筆者が${number}番目に述べていることは何か。`,
    choices: [`理由${number}は落ち葉である`, `理由${number}は工事である`, `理由${number}は魚である`, `理由${number}は蚊である`],
    answers: [2],
    answerPrinted: false,
    ...change,
  };
}

function stored(id: string, of: TruthQuestion, change: Partial<StoredQuestion> = {}): StoredQuestion {
  return {
    id,
    file: of.file,
    number: String(of.number),
    page: of.page,
    stem: of.stem ?? '',
    choices: of.choices ?? [],
    answer: of.choices?.[(of.answers[0] ?? 1) - 1] ?? null,
    answerSource: 'ai_inferred',
    passage: '',
    blanksNotRead: false,
    itemKind: '',
    ...change,
  };
}

function shown(of: StoredQuestion, change: Partial<ShownQuestion> = {}): ShownQuestion {
  return { id: of.id, stem: of.stem, choices: of.choices, textBeforeAnswer: of.stem, source: `${of.file}, Page ${of.page}`, inferredMark: true, saysPassageNotRead: false, chosen: 1, grade: 'right', ...change };
}

function paper(questions: readonly TruthQuestion[]): Truth {
  return {
    schemaVersion: 1,
    name: 'paper',
    language: 'ja',
    files: [{ name: 'paper.pdf', pages: [] }],
    questions,
    passages: [
      { id: 'pond', file: 'paper.pdf', pages: [3], text: PASSAGE },
      { id: 'shelf', file: 'paper.pdf', pages: [4], text: OTHER_PASSAGE },
    ],
  };
}

test('width of characters, white space and drawn lines are no differences', () => {
  assert.equal(comparable('Ａ　１\n（ ）＿＿＿'), 'A1()');
  assert.equal(wrongShare('４５） 池の水', '45)池の水'), 0);
  assert.equal(wrongShare('池の水が濁る', '池の氷が濁る'), 1 / 6);
});

test('a printed text is found inside a longer one, with its recognition errors counted', () => {
  assert.equal(containedShare('落ち葉と餌', '原因は落ち葉と餌である'), 1);
  assert.equal(containedShare('落ち葉と餌', '原因は落ち薬と餌である'), 0.8);
  assert.equal(containedShare('', 'text'), 1);
});

test('questions match by content before number', () => {
  const [first, second] = [printed(50), printed(51)];
  const swapped = [stored('a', first, { number: '51' }), stored('b', second, { number: '50' })];
  const { pairs, byNumber } = matchQuestions([first, second], swapped);
  assert.equal(pairs.get(first)?.id, 'a');
  assert.equal(pairs.get(second)?.id, 'b');
  assert.equal(byNumber.size, 0);
});

test('two questions with the same words are told apart by number and page', () => {
  const first = printed(1, { section: '1' });
  const second = { ...first, section: '2', number: 7, page: 5 };
  const { pairs } = matchQuestions([first, second], [stored('late', second), stored('early', first)]);
  assert.equal(pairs.get(first)?.id, 'early');
  assert.equal(pairs.get(second)?.id, 'late');
});

test('the same stem with other choices is another question', () => {
  const stem = '筆者の考えに合うのはどれか。';
  const first = printed(57, { stem, choices: ['顔を合わせる日は共同の作業に使う', '出社日を週に三日へ増やす', '説明は全員で聞く', '連絡はメールにする'] });
  const second = printed(67, { stem, page: 9 });
  const { pairs } = matchQuestions([first, second], [stored('x', second)]);
  assert.equal(pairs.get(first), undefined);
  assert.equal(pairs.get(second)?.id, 'x');
});

test('a question with a broken content is still found by its number near its page', () => {
  const question = printed(45);
  const broken = stored('x', question, { stem: '???', choices: ['a', 'b'], page: 4 });
  const { pairs, byNumber } = matchQuestions([question], [broken]);
  assert.equal(pairs.get(question)?.id, 'x');
  assert.ok(byNumber.has(question));
  assert.equal(matchQuestions([question], [{ ...broken, page: 9 }]).pairs.size, 0);
});

test('a list of truths without stems, as of a real paper, matches by number', () => {
  const question = printed(45, { stem: null, choices: null, answers: [], passageId: 'pond' });
  const [result] = compare(paper([question]), [stored('x', printed(45), { passage: PASSAGE })], []).questions;
  assert.equal(result?.matchedBy, 'number');
  assert.equal(result?.stemWrongShare, null);
  assert.equal(result?.choices, null);
  assert.equal(result?.answer, 'unknown');
  assert.equal(result?.passage, 'whole');
});

test('what is left over is invented, or repeats a question', () => {
  const question = printed(50);
  const invented = stored('c', printed(99, { stem: 'この資料の題名は何か。', choices: ['甲', '乙', '丙', '丁'] }));
  const { unmatched } = compare(paper([question]), [stored('a', question), stored('b', question, { page: 8 }), invented], []);
  assert.deepEqual(unmatched.map(({ number, repeats }) => [number, repeats]), [['50', '9-50'], ['99', null]]);
});

test('labels go only when every choice carries its own', () => {
  assert.deepEqual(withoutLabels(['(A) one', '(B) two']), ['one', 'two']);
  assert.deepEqual(withoutLabels(['1　春', '２．夏']), ['春', '夏']);
  assert.deepEqual(withoutLabels(['4 units', '2 units']), ['4 units', '2 units']);
});

test('a choice with text of the page is reported, a misread character is not', () => {
  const question = printed(50);
  const choices = [...(question.choices ?? [])];
  const withFooter = compare(paper([question]), [stored('a', question, { choices: [...choices.slice(0, 3), `${choices[3]}－13－`] })], []);
  assert.deepEqual(withFooter.questions[0]?.choices?.withForeignText, [4]);
  const misread = compare(paper([question]), [stored('a', question, { choices: [`${choices[0]}。`, ...choices.slice(1)] })], []);
  assert.deepEqual(misread.questions[0]?.choices?.withForeignText, []);
  assert.equal(misread.questions[0]?.choices?.equal, false);
});

test('a bracket or a page number left on a text is reported beside foreign text', () => {
  const question = printed(50);
  const choices = question.choices ?? [];
  const [result] = compare(paper([question]), [stored('a', question, { stem: `${question.stem} (`, choices: [...choices.slice(0, 3), `${choices[3]} 1`] })], []).questions;
  assert.equal(result?.stemHasStrayCharacters, true);
  assert.deepEqual(result?.choices?.withStrayCharacters, [4]);
  assert.deepEqual(result?.choices?.withForeignText, []);
});

test('missing and reordered choices', () => {
  const question = printed(50);
  const choices = question.choices ?? [];
  const three = compare(paper([question]), [stored('a', question, { choices: choices.slice(0, 3) })], []);
  assert.equal(three.questions[0]?.choices?.missing, 1);
  const mixed = compare(paper([question]), [stored('a', question, { choices: [choices[0] ?? '', choices[2] ?? '', choices[1] ?? '', choices[3] ?? ''] })], []);
  assert.equal(mixed.questions[0]?.choices?.reordered, true);
});

test('a passage is whole, cut, that of others or missing', () => {
  const [own, other] = paper([]).passages;
  assert.ok(own && other);
  assert.equal(passageState(own, [own, other], `(2)\n${PASSAGE}\n(注)`).state, 'whole');
  assert.equal(passageState(own, [own, other], PASSAGE.slice(0, 30)).state, 'cut');
  assert.equal(passageState(own, [own, other], OTHER_PASSAGE).state, 'wrong');
  assert.equal(passageState(own, [own, other], '次の文章を読んで答えなさい。').state, 'missing');
});

test('answers: right, wrong, absent, one of two', () => {
  const question = printed(50);
  const answer = (change: Partial<StoredQuestion>, of = question): string | undefined => compare(paper([of]), [stored('a', of, change)], []).questions[0]?.answer;
  assert.equal(answer({}), 'right');
  assert.equal(answer({ answer: question.choices?.[0] ?? '' }), 'wrong');
  assert.equal(answer({ answer: null }), 'absent');
  assert.equal(answer({ answer: null, blanksNotRead: true }), 'absent');
  assert.equal(answer({ answer: null, itemKind: 'word_order' }), 'left-to-the-learner');
  assert.equal(
    answer({ answer: null, itemKind: 'word_order', blanksNotRead: true }),
    'left-to-the-learner',
  );
  assert.equal(answer({}, printed(50, { answers: [2, 3] })), 'one-of-several');
});

test('an answer is read with any label, and with text of the page beside it', () => {
  const question = printed(50, { choices: ['合致', '折衷', '一貫', '合意'], answers: [4] });
  for (const answer of ['合意', '(D) 合意', '4 合意', '４．合意', '4 合意 問題6 次の文の']) assert.equal(printedChoiceOf(question, answer), 4, answer);
  assert.equal(printedChoiceOf(question, '(B) 折衷'), 2);
  assert.equal(printedChoiceOf(question, '別の言葉'), null);
  // Two choices in one text name neither.
  assert.equal(printedChoiceOf(question, '一貫 4 合意 問題6 次の文の'), null);
  const units = printed(1, { choices: ['2 units', '4 units'], answers: [2] });
  assert.equal(printedChoiceOf(units, '4 units'), 2);
});

test('a choice stands whole only as its own piece', () => {
  const place = printed(2, { choices: ['in', 'on', 'at', 'by'], answers: [3] });
  assert.equal(printedChoiceOf(place, 'The water is cold'), null);
  assert.equal(printedChoiceOf(place, '(C) at Question 2'), 3);
  // Two choices that each stand whole name neither.
  assert.equal(printedChoiceOf(place, 'at by the gate'), null);
  const units = printed(1, { choices: ['2 units', '4 units'], answers: [2] });
  assert.equal(printedChoiceOf(units, '4 units 問題6 次の文の'), 2);
  const short = printed(4, { choices: ['甲', '乙'], answers: [1] });
  assert.equal(printedChoiceOf(short, '前置きの甲はここで述べる'), null);
  assert.equal(printedChoiceOf(short, '甲はここで述べる'), 1);
  assert.equal(printedChoiceOf(short, '1 甲はここで述べる'), 1);
});

test('an answer is unknown when the list of truths has no choices', () => {
  const question = printed(45, { choices: null, answers: [2] });
  assert.equal(compare(paper([question]), [stored('x', printed(45))], []).questions[0]?.answer, 'unknown');
});

test('an inferred answer must be marked, and a printed one must not', () => {
  const question = printed(50);
  const inferred = stored('a', question);
  const first = (truth: TruthQuestion, of: StoredQuestion, seen: readonly ShownQuestion[]) => compare(paper([truth]), [of], seen).questions[0];
  assert.equal(first(question, inferred, [shown(inferred)])?.givenThoughInferred, false);
  assert.equal(first(question, inferred, [shown(inferred, { inferredMark: false })])?.givenThoughInferred, true);
  assert.equal(first(question, { ...inferred, answerSource: 'source' }, [])?.givenThoughInferred, true);
  const told = { ...question, answerPrinted: true };
  const given = { ...inferred, answerSource: 'source' };
  assert.equal(first(told, inferred, [])?.inferredThoughPrinted, true);
  assert.equal(first(told, given, [shown(given, { inferredMark: false })])?.inferredThoughPrinted, false);
  assert.equal(first(told, given, [shown(given, { inferredMark: true })])?.inferredThoughPrinted, true);
});

test('the practice is compared with what is stored and with the paper', () => {
  const question = printed(50, { passageId: 'pond' });
  const kept = stored('a', question, { passage: PASSAGE, answer: question.choices?.[0] ?? '' });
  const seen = shown(kept, { textBeforeAnswer: kept.stem, grade: 'wrong', source: 'paper.pdf, Page 4' });
  const comparison = compare(paper([question]), [kept], [seen]);
  assert.deepEqual(comparison.questions[0]?.shown, { likeStored: true, passage: 'missing', saysPassageNotRead: false, namesFile: true, namesPage: false, rightAnswerJudgedWrong: true });
  const findings = findingsOf(comparison, true);
  assert.deepEqual(findings.shownWithoutPassage, ['9-50']);
  assert.deepEqual(seriousProblems(outcome({ findings })), ['answerWrong 1', 'shownWithoutPassage 1', 'rightAnswerJudgedWrong 1']);
  assert.deepEqual(countsOf(comparison).passages, { expected: 1, whole: 1, shownWhole: 0 });
});

/** A case in which all went well; each test spoils one thing. */
function outcome(change: Partial<CaseOutcome> = {}): CaseOutcome {
  const question = printed(50);
  const kept = stored('a', question);
  return {
    name: 'paper',
    files: paper([]).files,
    sources: [{ file: 'paper.pdf', status: 'ready', jobs: [{ status: 'succeeded', generated: 1 }] }],
    asked: [{ status: 'succeeded' }],
    findings: findingsOf(compare(paper([question]), [kept], [shown(kept)]), true),
    recording: null,
    recognizedLines: { found: 4, printed: 4 },
    practiceOffered: true,
    deniesQuestions: false,
    said: ['Uploading', 'Ready to review'],
    last: ['Ready to review'],
    errors: [],
    device: { textRecognition: { verdict: 'pass' }, languageModel: { backend: 'cuda' } },
    stopped: null,
    ...change,
  };
}

const spoken = (change: Partial<RecordingResult> = {}): RecordingResult => ({
  scriptFound: 1,
  sentences: { found: 5, printed: 5 },
  parts: 3,
  timesInOrder: true,
  lastEndMs: 9_000,
  durationMs: 9_000,
  namedPlaces: { right: 3, shown: 3, missing: 0 },
  ...change,
});

test('a case in which all went well says so', () => {
  assert.deepEqual(seriousProblems(outcome()), []);
  assert.equal(closingLine(outcome()), 'paper: nothing serious');
  assert.deepEqual(seriousProblems(outcome({ recording: spoken() })), []);
});

test('a good file whose import failed is serious, and so is one the app refused', () => {
  const source = (status: string) => outcome({ sources: [{ file: 'paper.pdf', status, jobs: [] }] });
  for (const status of ['transcription_failed', 'extraction_failed', 'no_text_detected', 'processing']) {
    assert.deepEqual(seriousProblems(source(status)), ['goodFileFailed 1']);
  }
  assert.deepEqual(seriousProblems(outcome({ sources: [] })), ['goodFileFailed 1']);
});

test('a file the app has to refuse is serious only when it was accepted, or refused without a word', () => {
  const refused = {
    files: [{ name: 'locked.pdf', pages: [], mustBeRefused: true as const }],
    sources: [],
    asked: [],
    errors: ['HTTP 422 POST /projects/:id/sources'],
    last: ['Upload failed'],
  };
  assert.deepEqual(seriousProblems(outcome(refused)), []);
  const source = (status: string) => [{ file: 'locked.pdf', status, jobs: [] }];
  assert.deepEqual(seriousProblems(outcome({ ...refused, sources: source('no_text_detected'), last: ['No text was recognized.'] })), []);
  assert.deepEqual(seriousProblems(outcome({ ...refused, last: ['No source selected'] })), ['refusedWithoutWord 1']);
  assert.deepEqual(seriousProblems(outcome({ ...refused, sources: source('ready') })), ['uselessFileAccepted 1']);
});

test('the refusal of a file is no error, everything else in the same case is one', () => {
  const refusal = ['HTTP 422 POST /projects/:id/sources', 'console: Failed to load resource: the server responded with a status of 422 (Unprocessable Content)'];
  const seen = (errors: readonly string[], change: Partial<CaseOutcome> = {}) =>
    seriousProblems(outcome({ files: [{ name: 'locked.pdf', pages: [], mustBeRefused: true }], sources: [], asked: [], last: ['Upload failed'], errors, ...change }));
  assert.deepEqual(seen(refusal), []);
  assert.deepEqual(seen([...refusal, 'page: x is undefined']), ['errorsInPage 1']);
  assert.deepEqual(seen(['HTTP 500 POST /projects/:id/sources', 'console: Failed to load resource: the server responded with a status of 500 ()']), ['errorsInPage 2']);
  assert.deepEqual(seen([...refusal, 'HTTP 404 GET /projects/:id']), ['errorsInPage 1']);
  assert.deepEqual(seen([...refusal, ...refusal]), ['errorsInPage 2']);
  assert.deepEqual(seen(refusal, { files: paper([]).files }), ['goodFileFailed 1', 'errorsInPage 2']);
});

test('a second copy may be refused or explained, but not stored without a word', () => {
  const files = [...paper([]).files, { name: 'copy.pdf', pages: [], sameAs: 'paper.pdf' }];
  const ready = (file: string) => ({ file, status: 'ready', jobs: [] });
  const both = [ready('paper.pdf'), ready('copy.pdf')];
  assert.deepEqual(seriousProblems(outcome({ files, sources: both })), ['storedTwiceWithoutWord 1']);
  assert.deepEqual(seriousProblems(outcome({ files, sources: both, said: ['This file is already in the project.'] })), []);
  const refused = { files, sources: [ready('paper.pdf')], errors: ['HTTP 409 POST /projects/:id/sources'] };
  assert.deepEqual(seriousProblems(outcome({ ...refused, last: ['Upload failed'] })), []);
  assert.deepEqual(seriousProblems(outcome(refused)), ['refusedWithoutWord 1']);
  const during = outcome({
    files,
    sources: [ready('paper.pdf')],
    said: ['Uploading', 'This file is already in the project.', 'Preparing source evidence'],
    last: ['Ready to review', 'Questions are ready to edit.'],
    errors: ['HTTP 409 POST /projects/:id/sources'],
  });
  assert.deepEqual(seriousProblems(during), []);
  const progress = outcome({
    files,
    sources: [ready('paper.pdf')],
    said: ['Uploading', 'Preparing source evidence'],
    last: ['Preparing questions...'],
    errors: ['HTTP 409 POST /projects/:id/sources'],
  });
  assert.deepEqual(seriousProblems(progress), ['refusedWithoutWord 1']);
  const question = printed(50);
  const truth = { ...paper([question]), files };
  assert.deepEqual(withoutCopies(truth, [stored('b', question, { file: 'copy.pdf' }), stored('a', question)]).map(({ id }) => id), ['a']);
  const original = stored('original', question, { stem: 'これは別の文である。' });
  const copy = stored('copy', question, { file: 'copy.pdf' });
  const choose = chooser(truth, [copy, original]);
  assert.equal(choose('original', question.choices ?? []), 1);
  assert.equal(choose('copy', question.choices ?? []), 0);
});

test('a script of which nothing or not all is found is serious', () => {
  const heard = (change: Partial<RecordingResult>) => seriousProblems(outcome({ recording: spoken(change) }));
  assert.deepEqual(heard({ scriptFound: 0, sentences: { found: 0, printed: 237 }, parts: 0 }), ['scriptNotFound 1']);
  // Unrelated texts share characters in order.
  assert.deepEqual(heard({ scriptFound: 0.4, sentences: { found: 0, printed: 5 } }), ['scriptNotFound 1']);
  assert.deepEqual(heard({ scriptFound: 0.8, sentences: { found: 20, printed: 27 } }), ['sentencesMissing 7']);
  assert.deepEqual(heard({ timesInOrder: false, namedPlaces: { right: 1, shown: 3, missing: 2 } }), ['timesOutOfOrder 1', 'placesNamedWrong 2', 'placesNotShown 2']);
  assert.deepEqual(heard({ namedPlaces: null }), []);
});

test('every stored question the practice leaves out is serious, an invented one too', () => {
  const question = printed(50);
  const invented = stored('b', printed(99, { stem: 'この資料の題名は何か。', choices: ['甲', '乙', '丙', '丁'] }), { number: null });
  const findings = findingsOf(compare(paper([question]), [stored('a', question), invented], []), true);
  assert.deepEqual(findings.notShown, ['9-50', 'page 3, number none']);
  assert.deepEqual(seriousProblems(outcome({ findings })), ['invented 1', 'notShown 2']);
});

test('work that failed, a run that was cut short and words that are not true are serious', () => {
  const job = (status: string) => [{ file: 'paper.pdf', status: 'ready', jobs: [{ status, generated: 0 }] }];
  assert.deepEqual(seriousProblems(outcome({ sources: job('failed') })), ['questionJobFailed 1']);
  assert.deepEqual(seriousProblems(outcome({ sources: job('skipped_missing_model') })), ['questionJobFailed 1']);
  assert.deepEqual(seriousProblems(outcome({ asked: [{ status: 'succeeded' }, { status: 'failed' }, { status: 'time limit' }] })), ['askingFailed 2']);
  assert.deepEqual(seriousProblems(outcome({ practiceOffered: false })), ['practiceNotOffered 1']);
  assert.deepEqual(seriousProblems(outcome({ deniesQuestions: true })), ['deniesQuestions 1']);
  assert.deepEqual(seriousProblems(outcome({ errors: ['page: x', 'HTTP 500 GET /projects'] })), ['errorsInPage 2']);
  assert.deepEqual(seriousProblems(outcome({ stopped: 'time limit' })), ['stopped: time limit']);
});

test('the closing line names what is less serious after it', () => {
  const question = printed(50);
  const kept = stored('a', question, { stem: `${question.stem} (`, page: 4 });
  const findings = findingsOf(compare(paper([question]), [kept], [shown(kept, { source: 'paper.pdf, Page 3' })]), true);
  const seen = outcome({ findings, recognizedLines: { found: 3, printed: 4 }, device: { textRecognition: { verdict: 'fail' } } });
  const also = ['pageWrong 1', 'stemDiffers 1', 'strayCharacters 1', 'linesNotRecognized 1', 'deviceNotConfirmed 1'];
  assert.deepEqual(alsoWorthKnowing(seen), also);
  assert.equal(closingLine(seen), `paper: nothing serious; also ${also.join(', ')}`);
  assert.deepEqual(alsoWorthKnowing(outcome({ device: { failure: 'fetch failed' } })), ['deviceNotConfirmed 1']);
});

test('a blank that has only its number may be named in the words of the app', () => {
  const question = printed(41, { stem: '' });
  const kept = stored('a', question, { stem: '（41）' });
  const likeStored = (stem: string) => compare(paper([question]), [kept], [shown(kept, { stem })]).questions[0]?.shown?.likeStored;
  assert.equal(likeStored('Blank 41'), true);
  assert.equal(likeStored('Blank 4'), false);
  assert.equal(likeStored(''), false);
});

test('success is only what the interface says without a complaint beside it', () => {
  assert.equal(saysSuccess(['Ready to review', 'Questions are ready to edit.']), true);
  assert.equal(saysSuccess(['Ready to review', 'Could not prepare questions. Retry.']), false);
  assert.equal(saysSuccess(['Ready to review', 'Preparing questions...']), false);
});

test('the interface must not deny the questions it has', () => {
  const denial = 'No questions were generated from this source. It has no recognizable multiple-choice questions.';
  assert.equal(deniesQuestions([denial], 6), true);
  assert.equal(deniesQuestions([denial], 0), false);
});

test('a transcript is compared with a script that leaves things out', () => {
  const parts = [
    { startMs: 0, endMs: 4_000, text: 'これから練習を始めます。来月の講座に申し込みたいのですが。', durationMs: 9_000 },
    { startMs: 4_000, endMs: 9_000, text: 'もう締め切りでしょうか。', durationMs: 9_000 },
  ];
  const whole = recordingResult('来月の講座に申し込みたいのですが。もう締め切りでしょうか。', parts, ['0:00 – 0:04', '0:05 – 0:09']);
  assert.equal(whole.scriptFound, 1);
  assert.deepEqual(whole.sentences, { found: 2, printed: 2 });
  assert.equal(whole.timesInOrder, true);
  assert.deepEqual(whole.namedPlaces, { right: 1, shown: 2, missing: 0 });
  assert.deepEqual(recordingResult('来月の講座', parts, ['0:00 – 0:04', '']).namedPlaces, { right: 1, shown: 1, missing: 1 });
  assert.deepEqual(recordingResult('来月の講座', parts, []).namedPlaces, { right: 0, shown: 0, missing: 2 });
  // The page begins with six parts; without a browser there is no page.
  const many = Array.from({ length: 20 }, (_, index) => ({ ...parts[0], startMs: index * 1_000, endMs: index * 1_000 + 900, text: 'x', durationMs: 90_000 }));
  assert.equal(recordingResult('来月の講座', many, Array.from({ length: 6 }, (_, index) => `0:0${index} – 0:0${index}`)).namedPlaces?.missing, 0);
  assert.equal(recordingResult('来月の講座', parts, null).namedPlaces, null);
  assert.equal(recordingResult('来月の講座', [...parts].reverse(), []).timesInOrder, false);
  assert.equal(foundInOrder('abc', 'xaxcx'), 2);
});

test('recognized lines are counted on their own page', () => {
  const files = [{ name: 'a.pdf', pages: [{ number: 1, text: '落ち葉が積もった池\n短い' }, { number: 2, text: '梯子を共有する棚です' }] }];
  assert.deepEqual(recognizedLines(files, (_, page) => (page === 1 ? '落ち葉が積もった池' : '')), { found: 1, printed: 2 });
});

test('numbers that begin again keep their section, and an exhibit is what the question needs', () => {
  const question = { number: 1, stem: 'Which?', choices: ['a', 'b'], answer: [1, 2] };
  const made = certificationPaper({ title: 'Paper', sections: [{ title: 'One', questions: [question] }, { title: 'Two', questions: [{ ...question, exhibit: 'a | b' }] }] });
  assert.deepEqual(made.questions.map(({ section, number, passageId }) => [section, number, passageId]), [['1', 1, null], ['2', 1, '2-1']]);
  assert.deepEqual(made.passages, [{ id: '2-1', text: 'a | b' }]);
});

test('choices stand in as many columns as fit', () => {
  assert.equal(choiceColumns(['合致', '折衷', '一貫', '合意'], 44), 4);
  assert.equal(choiceColumns(['回復しにくい', '予測できない', 'はっきりと目立つ', '徐々に収まっている'], 44), 2);
  assert.equal(choiceColumns(['あ'.repeat(30), 'い', 'う', 'え'], 44), 1);
});

test('the truth names the page on which a question was printed', () => {
  const page = (number: number) => ({ heading: `H${number}`, text: `T${number}`, questions: [{ number, stem: 's', choices: ['a', 'b'], answer: [1] }] });
  const made = headedPages({ title: 'Book', pages: [page(1), page(2)] });
  const pages = [1, 2].map((number) => ({ number, text: `page ${number}`, questions: [number - 1], passages: [String(number)] }));
  const book = truthOf('book', made, 'book.pdf', pages);
  assert.deepEqual(book.questions.map(({ page: at, passageId }) => [at, passageId]), [[1, '1'], [2, '2']]);
  assert.deepEqual(book.passages.map(({ id, pages: at }) => [id, at]), [['1', [1]], ['2', [2]]]);
  assert.throws(() => truthOf('book', made, 'book.pdf', pages.slice(0, 1)), /was not printed/u);
});

test('blocks stand in the order of the printed page, and the answers on a page of their own', () => {
  const page = { heading: 'H', text: 'T', questions: [{ number: 7, stem: 's', choices: ['a', 'b'], answer: [2] }] };
  const made = headedPages({ title: 'Book', pages: [page, page] }, true);
  assert.deepEqual(made.blocks.map(({ question, passage, startsPage }) => [question ?? null, passage ?? null, startsPage === true]), [
    [null, null, false], [null, '1', false], [0, null, false],
    [null, null, true], [null, '2', false], [1, null, false],
    [null, null, true],
  ]);
  assert.ok(made.questions.every((question) => question.answerPrinted));
  assert.ok(headedPages({ title: 'Book', pages: [page] }).questions.every((question) => !question.answerPrinted));
});

test('stored questions keep their file and take the passage from its own field alone', () => {
  const files = new Map([['s1', 'paper.pdf']]);
  const row = { id: 'q', source_id: 's1', question: 'x', choices: ['a'], answer: null, answer_key_source: 'manual', citation_page: 2, source_question_number: '45', group_prompt: '問題9' };
  assert.equal(storedQuestion(row, files).file, 'paper.pdf');
  assert.equal(storedQuestion(row, files).passage, '');
  assert.equal(storedQuestion({ ...row, passage: PASSAGE }, files).passage, PASSAGE);
});

test('the same seed gives the same numbers', () => {
  const take = (seed: number): readonly number[] => {
    const random = seededRandom(seed);
    return [random(), random(), random()];
  };
  assert.deepEqual(take(224), take(224));
  assert.notDeepEqual(take(224), take(225));
  assert.ok(take(224).every((value) => value >= 0 && value < 1));
});

test('files made by hand have the form their readers expect', () => {
  // A published RC4 example: key "Key", text "Plaintext".
  assert.equal(rc4(Buffer.from('Key'), Buffer.from('Plaintext')).toString('hex'), 'bbf316e8d940af0ad3');
  const locked = pdfWithPassword('Question', 'secret').toString('latin1');
  assert.match(locked, /^%PDF-1\.4\n/u);
  assert.match(locked, /\/Encrypt 6 0 R/u);
  assert.doesNotMatch(locked, /Question/u);
  const picture = grainPicture(5, 2, 1);
  assert.equal(picture.length, 54 + 16 * 2);
  assert.equal(picture.readUInt32LE(2), picture.length);
  const dated = Buffer.from("/CreationDate (D:20261229140000+00'00')\n/ModDate (D:20261229140000+00'00')", 'latin1');
  assert.equal(withoutDates(dated).length, dated.length);
  assert.doesNotMatch(withoutDates(dated).toString('latin1'), /20261229/u);
});

/** A service that answers each request with what `answer` returns for it. */
async function withService(answer: (method: string, path: string, body: string) => readonly [number, unknown], use: (apiBase: string) => Promise<void>): Promise<void> {
  const server = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on('data', (part: Buffer) => parts.push(part));
    request.on('end', () => {
      const [status, body] = answer(request.method ?? '', request.url ?? '', Buffer.concat(parts).toString('utf8'));
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    });
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  try {
    await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((closed) => server.close(closed));
  }
}

test('without a browser a file keeps its name and kind, and a refusal is a result', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'first-use-'));
  const file = join(folder, 'recording.mp3');
  await writeFile(file, 'sound');
  const uploads: string[] = [];
  const bring = (status: number, body: unknown) => {
    let result: Awaited<ReturnType<typeof importWithoutBrowser>> | undefined;
    const answer = (method: string, path: string, sent: string): readonly [number, unknown] => {
      if (path === '/projects') return [201, { id: 'p' }];
      if (method === 'POST') uploads.push(sent);
      return [status, body];
    };
    const input = { file, language: 'ja', rounds: 0, questions: 1, timeoutMs: 10_000 };
    return withService(answer, async (apiBase) => void (result = await importWithoutBrowser({ apiBase, token: 't' }, input, async () => undefined))).then(() => result);
  };
  try {
    const refused = await bring(422, { code: 'validation_error', message: 'Source file is too large.' });
    assert.match(uploads[0] ?? '', /filename="recording\.mp3"\r\nContent-Type: audio\/mpeg/u);
    assert.deepEqual([refused?.projectId, refused?.last, refused?.errors], ['p', ['Source file is too large.'], ['HTTP 422 POST /projects/:id/sources']]);
    assert.deepEqual((await bring(500, null))?.errors, ['HTTP 500 POST /projects/:id/sources']);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test('without a browser a source that is not ready is not asked, and its state is the answer', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'first-use-'));
  const file = join(folder, 'blank.pdf');
  await writeFile(file, '%PDF');
  const calls: string[] = [];
  let result: Awaited<ReturnType<typeof importWithoutBrowser>> | undefined;
  const answer = (method: string, path: string): readonly [number, unknown] => {
    calls.push(`${method} ${path}`);
    if (path === '/projects') return [201, { id: 'p' }];
    if (method === 'POST') return [201, { id: 's' }];
    if (path.endsWith('/question-jobs')) return [200, { items: [] }];
    if (path.endsWith('/sources')) return [200, { items: [{ id: 's', status: 'no_text_detected', failure_message: null }] }];
    return [400, { message: 'not ready' }];
  };
  const input = { file, language: 'en', rounds: 3, questions: 1, timeoutMs: 12_000 };
  try {
    await withService(answer, async (apiBase) => {
      result = await importWithoutBrowser({ apiBase, token: 't' }, input, async () => undefined);
    });
    assert.equal(calls.some((call) => call.includes('question-generations')), false);
    assert.deepEqual([result?.asked, result?.last], [[], ['no_text_detected']]);
    const refused = {
      files: [{ name: 'blank.pdf', pages: [], mustBeRefused: true as const }],
      sources: [{ file: 'blank.pdf', status: 'no_text_detected', jobs: [] }],
      asked: [],
      last: result?.last ?? [],
    };
    assert.deepEqual(seriousProblems(outcome(refused)), []);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test('questions made before the first look at the work are counted', async () => {
  const done = { id: 'o', status: 'succeeded', generated_count: 10 };
  await withService(
    () => [200, { ...done, generated_count: 12 }],
    async (apiBase) => {
      const service = { apiBase, token: 't' };
      const deadline = Date.now() + 10_000;
      assert.deepEqual(await generationResult(service, '/x', done, deadline), { status: 'succeeded', generated: 10 });
      assert.deepEqual(await generationResult(service, '/x', { id: 'o', status: 'running' }, deadline), { status: 'succeeded', generated: 12 });
      assert.deepEqual(await generationResult(service, '/x', { id: 'o', status: 'running', generated_count: 3 }, 0), { status: 'time limit', generated: 3 });
    },
  );
});

test('a generation that never started fails at once', async () => {
  let calls = 0;
  await withService(
    () => {
      calls += 1;
      return [200, { id: 'o', status: 'running' }];
    },
    async (apiBase) => {
      const service = { apiBase, token: 't' };
      const deadline = Date.now() + 60_000;
      assert.deepEqual(await generationResult(service, '/x', null, deadline), { status: 'failed', generated: 0 });
      assert.deepEqual(await generationResult(service, '/x', { message: 'The source is not ready.' }, deadline), { status: 'failed', generated: 0 });
      assert.deepEqual(await generationResult(service, '/x', { status: 'succeeded', generated_count: 4 }, deadline), { status: 'succeeded', generated: 4 });
      assert.equal(calls, 0);
    },
  );
});

test('cases that were not begun are named, and one that fails does not end the others', async () => {
  const interrupt = new AbortController();
  const failures: string[] = [];
  const run = async (name: string): Promise<string> => {
    if (name === 'broken') throw new Error('x');
    if (name === 'last') interrupt.abort();
    return name;
  };
  const result = await runEach(['one', 'broken', 'last', 'never', 'neither'], { interrupt: interrupt.signal, run, failed: (name) => failures.push(name) });
  assert.deepEqual(result, { done: ['one', 'last'], notRun: ['broken', 'never', 'neither'] });
  assert.deepEqual(failures, ['broken']);
});

test('the clean-up goes on after a step of it failed', async () => {
  const done: string[] = [];
  const steps = [async () => Promise.reject(new Error('the browser is gone')), async () => void done.push('stopped')];
  const failures: unknown[] = [];
  await runEvenAfterFailure(steps, (error) => failures.push(error));
  assert.deepEqual([done, failures.length], [['stopped'], 1]);
});
