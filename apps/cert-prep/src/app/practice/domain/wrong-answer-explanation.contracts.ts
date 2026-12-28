import type {
  Language,
  WrongAnswerExplanationRead,
  WrongAnswerRead,
} from '../../core/domain';

export interface WrongAnswerExplanationState<TText = string> {
  readonly loading: boolean;
  readonly result: WrongAnswerExplanationRead | null;
  readonly error: TText | null;
}

export const EMPTY_EXPLANATION_STATE: WrongAnswerExplanationState<never> = {
  loading: false,
  result: null,
  error: null,
};

/**
 * Whether the model wrote a question's explanation. One of unknown origin
 * counts as the model's, because only the others are known.
 */
export function isWrittenByModel(
  origin: WrongAnswerRead['rationale_origin'] | undefined,
): boolean {
  return origin !== 'dictionary' && origin !== 'learner';
}

/**
 * Whether the AI is offered to explain a mistake. It may do so only from words
 * it did not write itself; for the others the service refuses. The English
 * interface does not offer it, because too many of its measured English
 * explanations were wrong.
 */
export function aiCanExplain(
  wrongAnswer: Pick<WrongAnswerRead, 'rationale_origin'>,
  language: Language,
): boolean {
  return language !== 'en' && !isWrittenByModel(wrongAnswer.rationale_origin);
}
