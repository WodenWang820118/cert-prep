import type {
  Language,
  PracticeAttemptRead,
  ReviewedAnswerRead,
  WrongAnswerRead,
} from '../../core/domain';

/**
 * Days from the mistake to the first review, and from each right answer that
 * counted to the next. The service decides by the same rule.
 */
const REVIEW_INTERVALS_IN_DAYS = [1, 3, 7] as const;

/** One of the three days on which a mistake has to be answered correctly. */
export interface ReviewDay {
  readonly interval: number;
  readonly state: 'done' | 'next' | 'later';
}

/** The three review days of a mistake; only the date of the next is known. */
export function reviewDays(
  wrongAnswer: Pick<WrongAnswerRead, 'review_days_done'>,
): readonly ReviewDay[] {
  const done = wrongAnswer.review_days_done;
  return REVIEW_INTERVALS_IN_DAYS.map((interval, index) => {
    if (index < done) return { interval, state: 'done' };
    return { interval, state: index === done ? 'next' : 'later' };
  });
}

/**
 * When the question of an answer comes back, as far as it is known now. The
 * answer knows it as of its own day, the listed mistakes as of when they were
 * loaded. Until they are loaded after the answer, and when that fails, they tell
 * of the time before it: with another last miss, or with fewer days done. Only
 * they can say that it is due: an answer never leaves its question due that day.
 */
export function presentReview(
  attempt: Pick<PracticeAttemptRead, 'id' | 'question_id'>,
  review: ReviewedAnswerRead,
  mistakes: readonly WrongAnswerRead[],
): Pick<ReviewedAnswerRead, 'next_review_on'> &
  Partial<Pick<WrongAnswerRead, 'is_due'>> {
  const listed = mistakes.find(
    ({ question_id }) => question_id === attempt.question_id,
  );
  if (review.next_review_on === null || listed === undefined) {
    return review;
  }
  const isKnown =
    listed.attempt_id === review.last_miss_attempt_id
      ? listed.review_days_done >= review.review_days_done
      : // Regraded as wrong, after the answer key was corrected.
        listed.attempt_id === attempt.id;
  return isKnown ? listed : review;
}

/**
 * A day of the learner's calendar, such as `2026-12-31`, in words. It is made
 * from its parts: read as a moment in UTC it would be the day before in every
 * time zone west of there.
 */
export function calendarDayLabel(day: string, language: Language): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(language, {
    month: 'short',
    day: 'numeric',
  }).format(new Date(year, month - 1, date));
}
