import type { QuestionWords } from './review-display.contracts';

/** A mistake in the list, in the words of the interface. */
export interface ListedMistake {
  readonly questionId: string;
  readonly words: QuestionWords;
  /** When it is reviewed: today, or its next day. */
  readonly day: string;
}

export interface ListedMistakesOfPlace {
  readonly key: string;
  readonly label: string;
  readonly missCount: number;
  readonly mistakes: readonly ListedMistake[];
}

export interface ListedMistakesOfSource {
  readonly key: string;
  readonly label: string;
  readonly places: readonly ListedMistakesOfPlace[];
}
