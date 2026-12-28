import type { Message } from '../../core/domain';

export interface AnswerKeyCorrectionState {
  readonly questionId: string | null;
  readonly saving: boolean;
  readonly message: Message | null;
  readonly error: Message | null;
}

export const NO_ANSWER_KEY_CORRECTION: AnswerKeyCorrectionState = {
  questionId: null,
  saving: false,
  message: null,
  error: null,
};
