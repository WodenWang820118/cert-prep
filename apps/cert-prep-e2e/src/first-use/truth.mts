/** What is really in the files of a case, question by question. It lies beside them as `truth.json`. */
import { readFile } from 'node:fs/promises';

export interface TruthQuestion {
  readonly file: string;
  readonly section: string;
  readonly number: number;
  /** The page on which the question begins. */
  readonly page: number;
  /** The mark of its group inside the section, such as `(1)`. */
  readonly group: string | null;
  readonly passageId: string | null;
  /** Null when the list was made without it (a real paper); empty when the paper prints none. */
  readonly stem: string | null;
  readonly choices: readonly string[] | null;
  /** The right choices, counted from 1; empty when unknown. */
  readonly answers: readonly number[];
  /** Whether the file itself tells the answer. */
  readonly answerPrinted: boolean;
}

export interface TruthPassage {
  readonly id: string;
  readonly file: string;
  readonly pages: readonly number[];
  readonly text: string;
}

export interface TruthFile {
  readonly name: string;
  readonly pages: readonly { readonly number: number; readonly text: string }[];
  /** Nobody can practise with it; the app has to say so. */
  readonly mustBeRefused?: true;
  /** The name of the file it is a copy of. The app may refuse it or explain it, not store it without a word. */
  readonly sameAs?: string;
}

export interface Truth {
  readonly schemaVersion: 1;
  readonly name: string;
  /** The entry of the app's source language list that a learner would choose. */
  readonly language: string;
  readonly files: readonly TruthFile[];
  readonly questions: readonly TruthQuestion[];
  readonly passages: readonly TruthPassage[];
  /** What is spoken in a recording, without the names of the speakers. */
  readonly script?: string;
}

export async function readTruth(file: string): Promise<Truth> {
  const truth = JSON.parse(await readFile(file, 'utf8')) as Truth;
  if (truth.schemaVersion !== 1 || !Array.isArray(truth.questions) || !Array.isArray(truth.files)) {
    throw new Error('The truth file is not readable.');
  }
  return truth;
}

/** A name for a question in a report: its section and number, never its text. */
export function questionLabel(question: Pick<TruthQuestion, 'section' | 'number'>): string {
  return question.section ? `${question.section}-${question.number}` : String(question.number);
}
