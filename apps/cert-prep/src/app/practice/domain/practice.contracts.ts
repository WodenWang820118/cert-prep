import type {
  PracticeAttemptRead,
  PracticeSessionCreate,
  PracticeSessionRead,
} from '../../core/domain';

/**
 * Practice session modes supported by the project question bank.
 */
export type PracticeSessionMode =
  | 'full_source'
  | 'random_draw'
  | 'review_retry';

/** The service takes no more questions into one practice. */
export const MAX_PRACTICE_QUESTIONS = 100;

/**
 * API payload for session creation, narrowed to the fields this store owns.
 */
export type PracticeSessionPayload = PracticeSessionCreate &
  Partial<{
    mode: PracticeSessionMode;
    source_id: string;
  }>;

export type PracticeSessionQuestion = PracticeSessionRead['questions'][number];

/** The question on screen; it is graded once it has an attempt. */
export interface ShownQuestion {
  readonly number: number;
  readonly total: number;
  /** Nothing for a question of an old session that is no longer kept. */
  readonly question: PracticeSessionQuestion | null;
  readonly attempt: PracticeAttemptRead | null;
}

/** The session's questions in their order. Old sessions kept the ids alone. */
export function practiceQuestionIds(
  session: PracticeSessionRead,
): readonly string[] {
  return session.questions.length > 0
    ? session.questions.map((question) => question.id)
    : session.question_ids;
}
