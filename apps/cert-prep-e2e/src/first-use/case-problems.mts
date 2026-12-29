/**
 * What the closing line of a case has to say. It may call a case harmless only
 * when the file came in, everything the file holds was found, everything that
 * was stored can be practised, and the interface said nothing untrue.
 */
import type { Findings } from './comparison-report.mts';
import type { RecordingResult } from './recording.mts';
import type { TruthFile } from './truth.mts';

type Row = Readonly<Record<string, unknown>>;

export interface CaseOutcome {
  readonly name: string;
  readonly files: readonly TruthFile[];
  /** The stored sources with their state and their question jobs. */
  readonly sources: readonly Row[];
  readonly asked: readonly { readonly status: string }[];
  readonly findings: Findings;
  readonly recording: RecordingResult | null;
  readonly recognizedLines: { readonly found: number; readonly printed: number };
  /** Whether the interface offered a practice after the import, when the import had made questions. */
  readonly practiceOffered: boolean;
  readonly deniesQuestions: boolean;
  /** Everything the interface said from the upload on. */
  readonly said: readonly string[];
  /** What the interface said last. */
  readonly last: readonly string[];
  readonly errors: readonly string[];
  readonly device: Row;
  readonly stopped: string | null;
}

/** What keeps a learner from practising what the paper asks. A character read wrong is none of these. */
const SERIOUS: readonly (keyof Findings)[] = [
  'missing', 'invented', 'repeated', 'choicesMissing', 'choicesReordered', 'choiceWithForeignText', 'passageMissing', 'passageCut', 'passageWrong',
  'answerWrong', 'answerAbsent', 'oneOfSeveralAnswers', 'givenThoughInferred', 'inferredThoughPrinted', 'notShown', 'shownUnlikeStored', 'shownWithoutPassage',
  'rightAnswerJudgedWrong',
];
const NOT_WELL = /preparing|could not|couldn.t|failed|no text was recognized|no questions were generated|needs attention|too large|not supported|unsupported|not (?:a )?readable|already|duplicate/iu;
const KNOWS_THE_FILE = /already|duplicate|same file/iu;
/** A stated refusal. Progress ("Preparing...") is not one: it only says the work goes on. */
const EXPLAINS = /could not|couldn.t|failed|no text was recognized|no questions were generated|needs attention|too large|not supported|unsupported|not (?:a )?readable|already|duplicate|same file|no_text_detected|canceled/iu;
/** Unrelated texts of one language share many characters in order. */
const SCRIPT_HEARD = 0.5;

/** Whether the interface said that something is wrong or not done yet. */
export function complains(statements: readonly string[]): boolean {
  return statements.some((text) => NOT_WELL.test(text));
}

const counted = (problems: Readonly<Record<string, number>>): readonly string[] =>
  Object.entries(problems).flatMap(([kind, count]) => (count > 0 ? [`${kind} ${count}`] : []));
const countedFindings = (findings: Findings, kinds: readonly (keyof Findings)[]): readonly string[] => counted(Object.fromEntries(kinds.map((kind) => [kind, findings[kind].length])));

const mayBeRefused = (file: TruthFile): boolean => file.mustBeRefused === true || file.sameAs !== undefined;

function fileProblems({ files, sources, said, last }: CaseOutcome): Readonly<Record<string, number>> {
  const isReady = ({ name }: TruthFile): boolean => sources.some((source) => source['file'] === name && source['status'] === 'ready');
  const useless = files.filter((file) => file.mustBeRefused);
  const copies = files.filter((file) => file.sameAs !== undefined);
  const refused = files.filter((file) => mayBeRefused(file) && !isReady(file)).length;
  return {
    goodFileFailed: files.filter((file) => !mayBeRefused(file) && !isReady(file)).length,
    uselessFileAccepted: useless.filter(isReady).length,
    storedTwiceWithoutWord: [...said, ...last].some((text) => KNOWS_THE_FILE.test(text)) ? 0 : copies.filter(isReady).length,
    refusedWithoutWord: [...said, ...last].some((text) => EXPLAINS.test(text)) ? 0 : refused,
  };
}

/** The refusal of a file is an HTTP error, which the browser reports a second time. Each file explains one of both. */
const REFUSAL = [/^HTTP 4\d\d POST \/projects\/:id\/sources$/u, /^console: Failed to load resource: the server responded with a status of 4\d\d\b/u];

function unexpectedErrors(files: readonly TruthFile[], errors: readonly string[]): number {
  const refusable = files.filter(mayBeRefused).length;
  return errors.length - REFUSAL.reduce((explained, kind) => explained + Math.min(refusable, errors.filter((error) => kind.test(error)).length), 0);
}

function recordingProblems({ scriptFound, sentences, timesInOrder, namedPlaces }: RecordingResult): Readonly<Record<string, number>> {
  const heard = scriptFound >= SCRIPT_HEARD;
  return {
    scriptNotFound: heard ? 0 : 1,
    sentencesMissing: heard ? sentences.printed - sentences.found : 0,
    timesOutOfOrder: timesInOrder ? 0 : 1,
    placesNamedWrong: namedPlaces ? namedPlaces.shown - namedPlaces.right : 0,
    placesNotShown: namedPlaces?.missing ?? 0,
  };
}

function workProblems({ files, sources, asked, practiceOffered, deniesQuestions, errors }: CaseOutcome): Readonly<Record<string, number>> {
  const jobs = sources.flatMap((source) => (Array.isArray(source['jobs']) ? (source['jobs'] as readonly Row[]) : []));
  return {
    questionJobFailed: jobs.filter((job) => job['status'] !== 'succeeded').length,
    askingFailed: asked.filter((round) => round.status !== 'succeeded').length,
    practiceNotOffered: practiceOffered ? 0 : 1,
    deniesQuestions: deniesQuestions ? 1 : 0,
    errorsInPage: unexpectedErrors(files, errors),
  };
}

export function seriousProblems(outcome: CaseOutcome): readonly string[] {
  return [
    ...(outcome.stopped === null ? [] : [`stopped: ${outcome.stopped}`]),
    ...counted(fileProblems(outcome)),
    ...(outcome.recording ? counted(recordingProblems(outcome.recording)) : []),
    ...countedFindings(outcome.findings, SERIOUS),
    ...counted(workProblems(outcome)),
  ];
}

/** What a learner can live with, so that the closing line hides nothing. */
export function alsoWorthKnowing({ findings, recognizedLines, device }: CaseOutcome): readonly string[] {
  const kinds = (Object.keys(findings) as (keyof Findings)[]).filter((kind) => !SERIOUS.includes(kind));
  const doubtful = Object.entries(device).filter(([part, value]) => {
    const verdict = (value as Row | null)?.['verdict'];
    return part === 'failure' || (verdict !== undefined && verdict !== 'pass');
  });
  return [...countedFindings(findings, kinds), ...counted({ linesNotRecognized: recognizedLines.printed - recognizedLines.found, deviceNotConfirmed: doubtful.length })];
}

export function closingLine(outcome: CaseOutcome): string {
  const also = alsoWorthKnowing(outcome);
  return `${outcome.name}: ${seriousProblems(outcome).join(', ') || 'nothing serious'}${also.length > 0 ? `; also ${also.join(', ')}` : ''}`;
}
