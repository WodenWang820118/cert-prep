/**
 * Compares three things question by question: what the file really holds, what
 * the service has stored, and what the practice has shown. Nothing here keeps a
 * text: a result has section and question numbers, counts and shares.
 */
import { comparable, containedShare, lengthOf, similarity, wrongShare } from './text-distance.mts';
import { questionLabel, type Truth, type TruthPassage, type TruthQuestion } from './truth.mts';

export interface StoredQuestion {
  readonly id: string;
  readonly file: string;
  readonly number: string | null;
  readonly page: number | null;
  readonly stem: string;
  readonly choices: readonly string[];
  readonly answer: string | null;
  /** `source`, `ai_inferred` or `manual`. */
  readonly answerSource: string;
  /** Empty when none is stored. */
  readonly passage: string;
  /** The service says the row of blanks was not read. */
  readonly blanksNotRead: boolean;
  /** The stored kind, such as `word_order`. */
  readonly itemKind: string;
}

export interface ShownQuestion {
  readonly id: string;
  readonly stem: string;
  readonly choices: readonly string[];
  /** All text of the practice, the passage beside the question too, before an answer was given. */
  readonly textBeforeAnswer: string;
  /** The place the practice names after the answer, with the name of the file. */
  readonly source: string | null;
  readonly inferredMark: boolean;
  /** It says that the question has a passage which was not read. */
  readonly saysPassageNotRead: boolean;
  /** Index of the choice that was given as the answer. */
  readonly chosen: number;
  readonly grade: 'right' | 'wrong' | null;
}

export type PassageState = 'whole' | 'cut' | 'wrong' | 'missing';
export type AnswerState = 'right' | 'one-of-several' | 'wrong' | 'absent' | 'left-to-the-learner' | 'unknown';

interface ChoiceResult {
  readonly equal: boolean;
  readonly wrongShare: number;
  readonly missing: number;
  readonly additional: number;
  /** All choices are there, but not in the printed order. */
  readonly reordered: boolean;
  /** Choices (from 1) that carry text which is not theirs. */
  readonly withForeignText: readonly number[];
  /** Choices (from 1) with a character or two of a label, a bracket or a page number left on them. */
  readonly withStrayCharacters: readonly number[];
}

interface ShownResult {
  readonly likeStored: boolean;
  readonly passage: PassageState | null;
  readonly saysPassageNotRead: boolean;
  readonly namesFile: boolean;
  readonly namesPage: boolean;
  /** The printed right answer was given, and the practice said it was wrong. */
  readonly rightAnswerJudgedWrong: boolean;
}

export interface QuestionResult {
  readonly label: string;
  readonly file: string;
  readonly page: number;
  readonly matchedBy: 'content' | 'number' | null;
  readonly numberRight?: boolean;
  readonly pageRight?: boolean;
  /** Null when the list of truths has no stem. */
  readonly stemWrongShare?: number | null;
  readonly stemHasStrayCharacters?: boolean;
  readonly choices?: ChoiceResult | null;
  readonly passage?: PassageState | null;
  readonly passageShare?: number;
  readonly answer?: AnswerState;
  readonly givenThoughInferred?: boolean;
  readonly inferredThoughPrinted?: boolean;
  /** Null when the practice did not show the question. */
  readonly shown?: ShownResult | null;
}

export interface UnmatchedQuestion {
  readonly number: string | null;
  readonly page: number | null;
  readonly file: string;
  readonly shown: boolean;
  /** The question it repeats, when it is no invention. */
  readonly repeats: string | null;
}

export interface Comparison {
  readonly questions: readonly QuestionResult[];
  readonly unmatched: readonly UnmatchedQuestion[];
}

/** Below this a stored question is not taken for the printed one by its content. */
const SAME_QUESTION = 0.6;
const WHOLE_PASSAGE = 0.9;
/** Two unrelated texts of one language already share about a quarter in order. */
const NO_PASSAGE = 0.35;
const OTHER_PASSAGE = 0.5;
const WHOLE_CHOICE = 0.9;
/** Recognition can double a character; a word more is text from elsewhere. */
const FOREIGN_CHARACTERS = 3;

const LABEL = /^\s*[(（[]?\s*([1-9１-９A-Ha-h①-⑨])\s*(?:[)）\].．、:：]\s*|\s+)/u;

/** Takes `1`, `(A)` or `B.` away when every choice carries its own ordinal. */
export function withoutLabels(choices: readonly string[]): readonly string[] {
  const labels = choices.map((choice) => LABEL.exec(choice));
  const inOrder = labels.every((label, index) => {
    const mark = label?.[1]?.normalize('NFKC').toUpperCase();
    return mark === String(index + 1) || mark === 'ABCDEFGH'[index];
  });
  return inOrder ? choices.map((choice, index) => choice.slice(labels[index]?.[0].length ?? 0)) : choices;
}

function bestSimilarity(choice: string, others: readonly string[]): number {
  return Math.max(0, ...others.map((other) => similarity(choice, other)));
}

/** How surely a stored question is this printed one, by what it says. */
export function contentScore(truth: TruthQuestion, stored: StoredQuestion): number {
  if (truth.choices === null || truth.choices.length === 0) return truth.stem ? containedShare(truth.stem, stored.stem) : 0;
  const choices = withoutLabels(stored.choices);
  const sum = truth.choices.reduce((total, choice) => total + bestSimilarity(choice, choices), 0);
  const ofChoices = sum / Math.max(truth.choices.length, 1);
  if (!truth.stem) return ofChoices;
  const ofStem = Math.max(similarity(truth.stem, stored.stem), 0.95 * containedShare(truth.stem, stored.stem));
  return 0.4 * ofStem + 0.6 * ofChoices;
}

const sameNumber = (truth: TruthQuestion, stored: StoredQuestion): boolean =>
  stored.number !== null && comparable(stored.number).replaceAll(/\D/gu, '') === String(truth.number);
const samePage = (truth: TruthQuestion, stored: StoredQuestion): boolean => stored.file === truth.file && stored.page === truth.page;

interface Pair {
  readonly truth: TruthQuestion;
  readonly stored: StoredQuestion;
  readonly score: number;
}

function takeBest(pairs: readonly Pair[], taken: Map<TruthQuestion, StoredQuestion>): void {
  const used = new Set(taken.values());
  for (const { truth, stored } of pairs.toSorted((left, right) => right.score - left.score)) {
    if (taken.has(truth) || used.has(stored)) continue;
    taken.set(truth, stored);
    used.add(stored);
  }
}

/** Content first; what is left over by its number on the same or the next page. */
export function matchQuestions(
  truths: readonly TruthQuestion[],
  stored: readonly StoredQuestion[],
): { readonly pairs: ReadonlyMap<TruthQuestion, StoredQuestion>; readonly byNumber: ReadonlySet<TruthQuestion>; readonly scores: ReadonlyMap<StoredQuestion, Pair> } {
  const all = truths.flatMap((truth) =>
    stored.map((question) => {
      const content = contentScore(truth, question);
      // Equal contents (a cloze twice in one paper) are told apart by number and page.
      return { truth, stored: question, content, score: content + (sameNumber(truth, question) ? 0.02 : 0) + (samePage(truth, question) ? 0.01 : 0) };
    }),
  );
  const taken = new Map<TruthQuestion, StoredQuestion>();
  takeBest(all.filter((pair) => pair.content >= SAME_QUESTION), taken);
  const byContent = new Set(taken.keys());
  const near = all.filter(
    ({ truth, stored: question }) => sameNumber(truth, question) && question.file === truth.file && question.page !== null && Math.abs(question.page - truth.page) <= 1,
  );
  takeBest(near, taken);
  const scores = new Map<StoredQuestion, Pair>();
  for (const pair of all) if (pair.content >= SAME_QUESTION && pair.score > (scores.get(pair.stored)?.score ?? 0)) scores.set(pair.stored, pair);
  return { pairs: taken, byNumber: new Set([...taken.keys()].filter((truth) => !byContent.has(truth))), scores };
}

/** All of the printed text and a little more. */
function hasStrayCharacters(printed: string, stored: string): boolean {
  const expected = comparable(printed);
  const actual = comparable(stored);
  return expected !== '' && actual !== expected && actual.includes(expected) && lengthOf(actual) - lengthOf(expected) < FOREIGN_CHARACTERS;
}

function compareChoices(printed: readonly string[], storedChoices: readonly string[]): ChoiceResult {
  const stored = withoutLabels(storedChoices);
  const expected = printed.map(comparable);
  const actual = stored.map(comparable);
  const equal = expected.length === actual.length && expected.every((choice, index) => choice === actual[index]);
  const length = expected.reduce((sum, choice) => sum + lengthOf(choice), 0);
  const wrong = printed.reduce((sum, choice, index) => sum + wrongShare(choice, stored[index] ?? '') * Math.max(1, lengthOf(expected[index] ?? '')), 0);
  const withForeignText = stored.flatMap((choice, index) => {
    const own = printed[index];
    if (own === undefined) return [];
    return lengthOf(actual[index] ?? '') - lengthOf(comparable(own)) >= FOREIGN_CHARACTERS && containedShare(own, choice) >= 0.7 ? [index + 1] : [];
  });
  return {
    equal,
    wrongShare: equal ? 0 : wrong / Math.max(1, length),
    missing: Math.max(0, printed.length - stored.length),
    additional: Math.max(0, stored.length - printed.length),
    reordered: !equal && expected.length === actual.length && expected.toSorted().join('\n') === actual.toSorted().join('\n'),
    withForeignText,
    withStrayCharacters: printed.flatMap((choice, index) => (hasStrayCharacters(choice, stored[index] ?? '') ? [index + 1] : [])),
  };
}

/** Whether a question's own passage stands in a text, or the passage of others. */
export function passageState(own: TruthPassage, others: readonly TruthPassage[], text: string): { readonly state: PassageState; readonly share: number } {
  const share = containedShare(own.text, text);
  if (share >= WHOLE_PASSAGE) return { state: 'whole', share };
  if (share >= NO_PASSAGE) return { state: 'cut', share };
  const isAnother = others.some((other) => other !== own && containedShare(other.text, text) >= OTHER_PASSAGE);
  return { state: isAnother ? 'wrong' : 'missing', share };
}

/**
 * A choice stands as its own piece. ASCII letters and digits need a word boundary,
 * so one choice is not found inside another word. Japanese and Chinese have no
 * boundaries: one or two characters count only when the text begins with them,
 * or when white space sets them apart.
 */
function standsAlone(choice: string, text: string): boolean {
  if (comparable(choice) === '' || containedShare(choice, text) < WHOLE_CHOICE) return false;
  const letters = [...choice.normalize('NFKC')].filter((char) => /\p{L}|\p{N}/u.test(char));
  if (letters.length === 0) return true;
  if (letters.every((char) => /[0-9A-Za-z]/u.test(char))) {
    const pattern = letters.join('[^0-9A-Za-z]*');
    return new RegExp(`(?<![0-9A-Za-z])${pattern}(?![0-9A-Za-z])`, 'u').test(text.normalize('NFKC'));
  }
  if (letters.length <= 2) {
    const own = comparable(choice);
    return comparable(text).startsWith(own) || text.split(/\s+/u).some((piece) => comparable(piece) === own);
  }
  return true;
}

/** The printed choice an answer names: by its words, or as the only one that stands whole in it beside text of the page. */
export function printedChoiceOf(truth: TruthQuestion, answer: string): number | null {
  const choices = truth.choices ?? [];
  const bare = answer.replace(LABEL, '');
  const scores = choices.map((choice) => Math.max(similarity(choice, answer), similarity(choice, bare)));
  const best = Math.max(0, ...scores);
  if (best >= 0.5) return scores.indexOf(best) + 1;
  const whole = choices.flatMap((choice, index) => ([answer, bare].some((text) => standsAlone(choice, text)) ? [index + 1] : []));
  return whole.length === 1 ? (whole[0] ?? null) : null;
}

function answerState(truth: TruthQuestion, stored: StoredQuestion): AnswerState {
  if (!stored.answer?.trim()) {
    return stored.itemKind === 'word_order' ? 'left-to-the-learner' : 'absent';
  }
  if (truth.answers.length === 0 || truth.choices === null) return 'unknown';
  const choice = printedChoiceOf(truth, stored.answer);
  if (choice === null || !truth.answers.includes(choice)) return 'wrong';
  return truth.answers.length > 1 ? 'one-of-several' : 'right';
}

/** The practice shows the stored words, or names a blank that is stored with its number alone. */
function asksTheSame(stored: string, shown: string): boolean {
  if (comparable(shown) === comparable(stored)) return true;
  const numberOf = (text: string): string => comparable(text).replaceAll(/\D/gu, '');
  const isBareNumber = numberOf(stored) !== '' && !/\p{L}/u.test(comparable(stored));
  return isBareNumber && numberOf(shown) === numberOf(stored);
}

function shownResult(truth: Truth, question: TruthQuestion, stored: StoredQuestion, shown: ShownQuestion): ShownResult {
  const passage = truth.passages.find((candidate) => candidate.id === question.passageId);
  const given = printedChoiceOf(question, shown.choices[shown.chosen] ?? '');
  const source = shown.source?.normalize('NFKC') ?? '';
  const sameChoices = withoutLabels(stored.choices).map(comparable).join('\n') === withoutLabels(shown.choices).map(comparable).join('\n');
  return {
    likeStored: asksTheSame(stored.stem, shown.stem) && sameChoices,
    passage: passage ? passageState(passage, truth.passages, shown.textBeforeAnswer).state : null,
    saysPassageNotRead: shown.saysPassageNotRead,
    namesFile: source.includes(question.file.normalize('NFKC')),
    namesPage: new RegExp(`(?<!\\d)${question.page}(?!\\d)`, 'u').test(source.replaceAll(question.file.normalize('NFKC'), '')),
    rightAnswerJudgedWrong: given !== null && question.answers.includes(given) && shown.grade === 'wrong',
  };
}

function compareOne(truth: Truth, question: TruthQuestion, stored: StoredQuestion, shown: ShownQuestion | undefined): Omit<QuestionResult, 'label' | 'file' | 'page' | 'matchedBy'> {
  const passage = truth.passages.find((candidate) => candidate.id === question.passageId);
  const found = passage ? passageState(passage, truth.passages, `${stored.passage}\n${stored.stem}`) : null;
  const answer = answerState(question, stored);
  const inferred = stored.answerSource === 'ai_inferred';
  const isGiven = answer !== 'absent' && answer !== 'left-to-the-learner';
  return {
    numberRight: sameNumber(question, stored),
    pageRight: samePage(question, stored),
    stemWrongShare: question.stem === null || question.stem === '' ? null : wrongShare(question.stem, stored.stem),
    stemHasStrayCharacters: hasStrayCharacters(question.stem ?? '', stored.stem),
    choices: question.choices === null ? null : compareChoices(question.choices, stored.choices),
    passage: found?.state ?? null,
    ...(found ? { passageShare: found.share } : {}),
    answer,
    givenThoughInferred: !question.answerPrinted && isGiven && (!inferred || (shown !== undefined && !shown.inferredMark)),
    inferredThoughPrinted: question.answerPrinted && isGiven && (inferred || shown?.inferredMark === true),
    shown: shown ? shownResult(truth, question, stored, shown) : null,
  };
}

/** The questions of a second copy repeat those of the first and say nothing about the paper. */
export function withoutCopies(truth: Truth, stored: readonly StoredQuestion[]): readonly StoredQuestion[] {
  const copies = new Set(truth.files.filter((file) => file.sameAs !== undefined).map((file) => file.name));
  return stored.filter((question) => !copies.has(question.file));
}

export function compare(truth: Truth, stored: readonly StoredQuestion[], shown: readonly ShownQuestion[]): Comparison {
  const { pairs, byNumber, scores } = matchQuestions(truth.questions, stored);
  const shownById = new Map(shown.map((question) => [question.id, question]));
  const questions = truth.questions.map((question): QuestionResult => {
    const match = pairs.get(question);
    const place = { label: questionLabel(question), file: question.file, page: question.page };
    if (!match) return { ...place, matchedBy: null };
    return { ...place, matchedBy: byNumber.has(question) ? 'number' : 'content', ...compareOne(truth, question, match, shownById.get(match.id)) };
  });
  const matched = new Set(pairs.values());
  const unmatched = stored
    .filter((question) => !matched.has(question))
    .map((question) => {
      const repeated = scores.get(question)?.truth;
      return { number: question.number, page: question.page, file: question.file, shown: shownById.has(question.id), repeats: repeated ? questionLabel(repeated) : null };
    });
  return { questions, unmatched };
}
