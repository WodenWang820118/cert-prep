import type { Message } from '../../core/domain';

export interface WrongAnswerExplanationState<TText = string> {
  loading: boolean;
  result: TText | null;
  error: TText | null;
  fallback: boolean;
}

export interface AnswerKeyCorrectionState {
  questionId: string | null;
  saving: boolean;
  message: Message | null;
  error: Message | null;
}
