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
 * The AI may explain a mistake only from words it did not write itself; for
 * the others the service refuses.
 */
export function aiCanExplain(
  wrongAnswer: Pick<WrongAnswerRead, 'rationale_origin'>,
): boolean {
  return (
    wrongAnswer.rationale_origin === 'dictionary' ||
    wrongAnswer.rationale_origin === 'learner'
  );
}

export interface AnswerKeyCorrectionState {
  questionId: string | null;
  saving: boolean;
  message: Message | null;
  error: Message | null;
}
