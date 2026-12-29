import type {
  PracticeAttemptRead,
  PracticeSessionRead,
  ReviewedAnswerRead,
  WrongAnswerRead,
} from '../../core/domain';
import type { PracticeSessionQuestion } from '../domain';

/** A question with the choices A and B, of which A is right. */
export function practiceQuestion(
  id: string,
  overrides: Partial<PracticeSessionQuestion> = {},
): PracticeSessionQuestion {
  return {
    id,
    question: `Question ${id}`,
    choices: ['A', 'B'],
    answer: 'A',
    rationale: 'Because A is cited.',
    rationale_origin: 'learner',
    citation_page: 1,
    source_excerpt: 'Source excerpt.',
    source_id: 'source-1',
    answer_key_source: null,
    passage: null,
    ...overrides,
  };
}

export function practiceSession(
  questions: PracticeSessionQuestion[],
  overrides: Partial<PracticeSessionRead> = {},
): PracticeSessionRead {
  return {
    id: 'session-1',
    project_id: 'project-1',
    question_ids: questions.map((question) => question.id),
    questions,
    mode: 'random_draw',
    source_id: null,
    question_count: questions.length,
    random_seed: 1,
    status: 'active',
    created_at: '2026-06-17T00:00:00Z',
    completed_at: null,
    abandoned_at: null,
    attempts: [],
    ...overrides,
  };
}

export function practiceAttempt(
  questionId: string,
  answer: string,
  review: PracticeAttemptRead['review'] = null,
): PracticeAttemptRead {
  return {
    id: `attempt-${questionId}`,
    session_id: 'session-1',
    project_id: 'project-1',
    question_id: questionId,
    selected_answer: answer,
    is_correct: answer === 'A',
    created_at: '2026-06-17T00:01:00Z',
    choice_removed: false,
    review,
  };
}

/** The first of the three review days is done; the last miss was B, long ago. */
export function reviewedAnswer(
  overrides: Partial<ReviewedAnswerRead> = {},
): ReviewedAnswerRead {
  return {
    effect: 'counted',
    review_days_done: 1,
    next_review_on: '2026-12-31',
    last_miss_attempt_id: 'attempt-missed',
    last_miss_answer: 'B',
    ...overrides,
  };
}

/** The question `id`, missed once with B and due today. */
export function mistake(
  id: string,
  overrides: Partial<WrongAnswerRead> = {},
): WrongAnswerRead {
  return {
    attempt_id: `attempt-${id}`,
    session_id: 'session-1',
    question_id: id,
    question: `Question ${id}`,
    selected_answer: 'B',
    correct_answer: 'A',
    rationale: 'Because A is cited.',
    rationale_origin: 'learner',
    citation_page: 1,
    source_excerpt: 'Source excerpt.',
    source_id: 'source-1',
    created_at: '2026-12-27T00:00:00Z',
    answer_key_source: null,
    passage: null,
    miss_count: 1,
    review_days_done: 0,
    next_review_on: '2026-12-28',
    is_due: true,
    ...overrides,
  };
}
