import type { Message } from '../../core/domain';

/** The correction of one question's answer: on its way, or how it ended. */
export interface AnswerKeyCorrectionState {
  readonly saving: boolean;
  readonly message: Message | null;
  readonly error: Message | null;
}

export const NO_ANSWER_KEY_CORRECTION: AnswerKeyCorrectionState = {
  saving: false,
  message: null,
  error: null,
};
