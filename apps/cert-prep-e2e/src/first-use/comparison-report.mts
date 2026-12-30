/** Counts and a short table of a comparison. Names of questions are their section and number; no text of a paper. */
import { complains } from './case-problems.mts';
import type { Comparison, QuestionResult } from './comparison.mts';
import type { Statement } from './learner.mts';
import type { RecordingResult } from './recording.mts';
import { comparable, containedShare } from './text-distance.mts';
import type { TruthFile } from './truth.mts';

/** Every kind of defect with the questions that have it. */
export interface Findings {
  readonly missing: readonly string[];
  readonly invented: readonly string[];
  readonly repeated: readonly string[];
  readonly foundByNumberOnly: readonly string[];
  readonly numberWrong: readonly string[];
  readonly pageWrong: readonly string[];
  readonly stemDiffers: readonly string[];
  readonly choicesDiffer: readonly string[];
  readonly choicesMissing: readonly string[];
  readonly choicesReordered: readonly string[];
  readonly choiceWithForeignText: readonly string[];
  readonly strayCharacters: readonly string[];
  readonly passageMissing: readonly string[];
  readonly passageCut: readonly string[];
  readonly passageWrong: readonly string[];
  readonly answerWrong: readonly string[];
  readonly answerAbsent: readonly string[];
  /** Without an answer, and it says why: its blanks were not read. */
  readonly answerLeftToTheLearner: readonly string[];
  readonly oneOfSeveralAnswers: readonly string[];
  readonly givenThoughInferred: readonly string[];
  readonly inferredThoughPrinted: readonly string[];
  /** Stored, and the practice did not ask it: printed, invented or repeated. */
  readonly notShown: readonly string[];
  readonly shownUnlikeStored: readonly string[];
  readonly shownWithoutPassage: readonly string[];
  /** The practice says that it did not read the passage. */
  readonly saysPassageNotRead: readonly string[];
  readonly sourceNotNamed: readonly string[];
  readonly rightAnswerJudgedWrong: readonly string[];
}

export function findingsOf(comparison: Comparison, practised: boolean): Findings {
  const labels = (holds: (question: QuestionResult) => boolean): readonly string[] => comparison.questions.filter(holds).map((question) => question.label);
  const found = (holds: (question: QuestionResult) => boolean): readonly string[] => labels((question) => question.matchedBy !== null && holds(question));
  const shown = (holds: (question: NonNullable<QuestionResult['shown']>) => boolean): readonly string[] => found((question) => question.shown !== null && question.shown !== undefined && holds(question.shown));
  const place = ({ number, page }: { readonly number: string | null; readonly page: number | null }): string => `page ${page ?? '?'}, number ${number ?? 'none'}`;
  return {
    missing: labels((question) => question.matchedBy === null),
    invented: comparison.unmatched.filter((question) => question.repeats === null).map(place),
    repeated: comparison.unmatched.flatMap((question) => question.repeats ?? []),
    foundByNumberOnly: found((question) => question.matchedBy === 'number'),
    numberWrong: found((question) => question.numberRight === false),
    pageWrong: found((question) => question.pageRight === false),
    stemDiffers: found((question) => (question.stemWrongShare ?? 0) > 0),
    choicesDiffer: found((question) => question.choices?.equal === false),
    choicesMissing: found((question) => (question.choices?.missing ?? 0) > 0),
    choicesReordered: found((question) => question.choices?.reordered === true),
    choiceWithForeignText: found((question) => (question.choices?.withForeignText.length ?? 0) > 0),
    strayCharacters: found((question) => question.stemHasStrayCharacters === true || (question.choices?.withStrayCharacters.length ?? 0) > 0),
    passageMissing: found((question) => question.passage === 'missing'),
    passageCut: found((question) => question.passage === 'cut'),
    passageWrong: found((question) => question.passage === 'wrong'),
    answerWrong: found((question) => question.answer === 'wrong'),
    answerAbsent: found((question) => question.answer === 'absent'),
    answerLeftToTheLearner: found((question) => question.answer === 'left-to-the-learner'),
    oneOfSeveralAnswers: found((question) => question.answer === 'one-of-several'),
    givenThoughInferred: found((question) => question.givenThoughInferred === true),
    inferredThoughPrinted: found((question) => question.inferredThoughPrinted === true),
    notShown: practised ? [...found((question) => question.shown === null && question.answer !== 'left-to-the-learner'), ...comparison.unmatched.filter((question) => !question.shown).map(place)] : [],
    shownUnlikeStored: shown((question) => !question.likeStored),
    shownWithoutPassage: shown((question) => question.passage !== null && question.passage !== 'whole'),
    saysPassageNotRead: shown((question) => question.saysPassageNotRead),
    sourceNotNamed: shown((question) => !question.namesFile || !question.namesPage),
    rightAnswerJudgedWrong: shown((question) => question.rightAnswerJudgedWrong),
  };
}

const SUCCESS = ['Ready to review', 'Questions are ready to edit.', 'Your questions are ready for a random draw.'];

/** Whether the last thing the interface said was that all is well. */
export function saysSuccess(last: readonly string[]): boolean {
  return last.some((text) => SUCCESS.includes(text)) && !complains(last);
}

export function deniesQuestions(last: readonly string[], found: number): boolean {
  return found > 0 && last.some((text) => text.startsWith('No questions were generated'));
}

/** How many printed lines of the pages stand in the recognized text of their page. */
export function recognizedLines(files: readonly TruthFile[], textOf: (file: string, page: number) => string): { readonly found: number; readonly printed: number } {
  let found = 0;
  let printed = 0;
  for (const file of files) {
    for (const page of file.pages) {
      const text = textOf(file.name, page.number);
      const lines = page.text.split('\n').filter((line) => comparable(line).length >= 6);
      printed += lines.length;
      found += lines.filter((line) => containedShare(line, text) >= 0.9).length;
    }
  }
  return { found, printed };
}

export interface CaseReport {
  readonly schemaVersion: 1;
  readonly name: string;
  readonly startedAt: string;
  readonly runtimeVersion: string;
  readonly questions: { readonly printed: number; readonly foundByImport: number; readonly found: number; readonly stored: number; readonly practised: number };
  readonly passages: { readonly expected: number; readonly whole: number; readonly shownWhole: number };
  readonly answers: { readonly right: number; readonly wrong: number; readonly absent: number; readonly oneOfSeveral: number };
  /** Of the printed characters of the stems and choices found, the share that differs. */
  readonly wrongCharacters: { readonly stems: number; readonly choices: number };
  readonly recognizedLines: { readonly found: number; readonly printed: number };
  readonly times: { readonly practiceOfferedMs: number | null; readonly importFinishedMs: number | null; readonly askedMs: number };
  readonly said: {
    readonly during: readonly Statement[];
    readonly last: readonly string[];
    readonly successWhileWrong: boolean;
    /** It says that there are no questions although there are. */
    readonly deniesQuestions: boolean;
  };
  readonly errors: readonly string[];
  readonly device: Readonly<Record<string, unknown>>;
  readonly sources: readonly Readonly<Record<string, unknown>>[];
  readonly recording: RecordingResult | null;
  readonly asked: readonly unknown[];
  /** What the closing line says: kinds with their number. */
  readonly serious: readonly string[];
  readonly also: readonly string[];
  readonly closingLine: string;
  readonly findings: Findings;
  readonly details: Comparison;
  /** Set when the run ended before everything was done. */
  readonly stopped: string | null;
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function countsOf({ questions, unmatched }: Comparison): Pick<CaseReport, 'passages' | 'answers' | 'wrongCharacters'> & { readonly found: number; readonly stored: number; readonly practised: number } {
  const found = questions.filter((question) => question.matchedBy !== null);
  const answered = (state: QuestionResult['answer']): number => found.filter((question) => question.answer === state).length;
  return {
    found: found.length,
    stored: found.length + unmatched.length,
    practised: found.filter((question) => question.shown).length + unmatched.filter((question) => question.shown).length,
    passages: {
      expected: found.filter((question) => question.passage !== null).length,
      whole: found.filter((question) => question.passage === 'whole').length,
      shownWhole: found.filter((question) => question.shown?.passage === 'whole').length,
    },
    answers: { right: answered('right'), wrong: answered('wrong'), absent: answered('absent'), oneOfSeveral: answered('one-of-several') },
    wrongCharacters: {
      stems: mean(found.flatMap((question) => question.stemWrongShare ?? [])),
      choices: mean(found.flatMap((question) => question.choices?.wrongShare ?? [])),
    },
  };
}

const seconds = (milliseconds: number | null): string => (milliseconds === null ? '-' : `${Math.round(milliseconds / 1000)} s`);
const percent = (share: number): string => `${(share * 100).toFixed(1)} %`;

/** One line for each case, for a report to people. */
export function reportTable(reports: readonly CaseReport[]): string {
  const head = ['file', 'printed', 'found by the import', 'found after asking', 'invented / repeated', 'foreign text in a choice / stray characters', 'passage whole (stored / shown)', 'answers right / wrong / absent', 'given though inferred / inferred though printed', 'wrong characters (stems / choices)', 'practice offered after', 'says success while wrong', 'denies questions it has', 'errors in the page'];
  const rows = reports.map((report) => [
    `${report.name}${report.stopped ? ` (stopped: ${report.stopped})` : ''}`,
    report.questions.printed,
    report.questions.foundByImport,
    report.questions.found,
    `${report.findings.invented.length} / ${report.findings.repeated.length}`,
    `${report.findings.choiceWithForeignText.length} / ${report.findings.strayCharacters.length}`,
    `${report.passages.whole} / ${report.passages.shownWhole} of ${report.passages.expected}`,
    `${report.answers.right} / ${report.answers.wrong} / ${report.answers.absent}`,
    `${report.findings.givenThoughInferred.length} / ${report.findings.inferredThoughPrinted.length}`,
    `${percent(report.wrongCharacters.stems)} / ${percent(report.wrongCharacters.choices)}`,
    seconds(report.times.practiceOfferedMs),
    report.said.successWhileWrong ? 'yes' : 'no',
    report.said.deniesQuestions ? 'yes' : 'no',
    report.errors.length,
  ]);
  const line = (cells: readonly unknown[]): string => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}
