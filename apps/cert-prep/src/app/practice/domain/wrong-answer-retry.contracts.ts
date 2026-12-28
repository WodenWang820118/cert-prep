import type {
  Message,
  WrongAnswerExplanationRead,
  WrongAnswerRead,
} from '../../core/domain';

export interface WrongAnswerExplanationState<TText = string> {
  loading: boolean;
  result: WrongAnswerExplanationRead | null;
  error: TText | null;
}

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
 * The AI may explain a mistake only from words it did not write itself; for
 * the others the service refuses.
 */
export function aiCanExplain(
  wrongAnswer: Pick<WrongAnswerRead, 'rationale_origin'>,
): boolean {
  return !isWrittenByModel(wrongAnswer.rationale_origin);
}

export interface AnswerKeyCorrectionState {
  questionId: string | null;
  saving: boolean;
  message: Message | null;
  error: Message | null;
}
