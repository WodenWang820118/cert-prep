"""When a mistake leaves the list: right answers on three days, further and further apart.

A day on which the answer was shown does not count: the learner looked at it, or saw it in the
grade of a right answer that did not count because a choice was removed.

The rule is computed from the attempts every time. Stored for it are two facts of each attempt,
whether a choice was removed before it and whether the learner had looked at the answer that
day, and the last look at the answer of each question.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, replace
from datetime import date, timedelta
from enum import Enum

from cert_prep_backend.practice.domain.attempt import PracticeAttempt

REVIEW_INTERVALS_IN_DAYS = (1, 3, 7)
"""Days from the wrong answer to the first review, and from each counted right answer to the next."""


@dataclass(frozen=True, slots=True)
class LearnerCalendar:
    """The learner's days: which one is today, and on which one a stored moment fell.

    Reviews are counted in calendar days, not in hours: a mistake made late in the evening is
    due the next morning, and "today" on the page is the day the rule means.
    """

    today: date
    day_of: Callable[[str], date]


@dataclass(frozen=True, slots=True)
class SpacedReview:
    """How far the review of one mistake has come."""

    miss_count: int
    # Right answers that counted since the last wrong answer, each on a day of its own.
    days_done: int
    # The day of the last wrong answer or, after it, of the last right answer that counted.
    counted_on: date
    # The days since then on which the answer was shown, as far as they matter.
    answer_shown_on: frozenset[date] = frozenset()

    @property
    def due_on(self) -> date:
        """The day the distance between the reviews sets, whatever was shown since."""

        return self.counted_on + timedelta(days=REVIEW_INTERVALS_IN_DAYS[self.days_done])

    def with_answer_shown(self, day: date) -> SpacedReview:
        return replace(self, answer_shown_on=self.answer_shown_on | {day})

    def is_far_enough(self, day: date) -> bool:
        """Whether the day is far enough from the one last counted.

        A day before the one last counted means that the computer's clock was ahead then and
        has been put back. Waiting for that day could take years, so the question is due.
        """

        return day >= self.due_on or day < self.counted_on

    def is_due(self, day: date) -> bool:
        """Whether a right answer on this day counts."""

        return self.next_day(day) <= day

    def next_day(self, today: date) -> date:
        """The day from which a right answer counts, as known today.

        A question that is overdue keeps the day it was due on. Once its answer was shown, the
        day after is the earliest one. A look on a day still to come was made while the
        computer's clock was ahead, and holds nothing up.
        """

        first = min(self.due_on, today) if self.is_far_enough(today) else self.due_on
        after_looks = [day + timedelta(days=1) for day in self.answer_shown_on if day <= today]
        return max([first, *after_looks])


class ReviewEffect(str, Enum):
    """What one answer did to the review of its question."""

    NEW_MISTAKE = "new_mistake"
    STARTED_OVER = "started_over"
    COUNTED = "counted"
    CLEARED = "cleared"
    NOT_DUE = "not_due"
    CHOICE_REMOVED = "choice_removed"
    ANSWER_SEEN = "answer_seen"


@dataclass(frozen=True, slots=True)
class ReviewedAnswer:
    """What one answer did to the review of its question, as it was on the day of the answer."""

    effect: ReviewEffect
    days_done: int
    # The day from which the next right answer counts; None once the mistake is cleared.
    next_day: date | None
    # The last wrong answer up to this one, which it may be itself.
    last_miss: PracticeAttempt


def review_after(
    attempts: Iterable[PracticeAttempt], day_of: Callable[[str], date]
) -> SpacedReview | None:
    """The review of one question after its attempts, oldest first; None when it is no mistake."""

    review: SpacedReview | None = None
    for step in _review_steps(attempts, day_of):
        review = step.review
    return review


def reviewed_answers(
    attempts: Iterable[PracticeAttempt], day_of: Callable[[str], date]
) -> dict[str, ReviewedAnswer]:
    """What each attempt at one question did, by its id; the attempts are oldest first.

    A right answer to a question that is no mistake did nothing and is left out.
    """

    reviewed: dict[str, ReviewedAnswer] = {}
    last_miss: PracticeAttempt | None = None
    for step in _review_steps(attempts, day_of):
        if not step.attempt.is_correct:
            last_miss = step.attempt
        if step.effect is None or last_miss is None:
            continue
        day, review = day_of(step.attempt.created_at), step.review
        reviewed[step.attempt.id] = ReviewedAnswer(
            effect=step.effect,
            days_done=len(REVIEW_INTERVALS_IN_DAYS) if review is None else review.days_done,
            next_day=None if review is None else review.next_day(day),
            last_miss=last_miss,
        )
    return reviewed


@dataclass(frozen=True, slots=True)
class _ReviewStep:
    attempt: PracticeAttempt
    # None when the question was no mistake and is none after the attempt.
    effect: ReviewEffect | None
    review: SpacedReview | None


def _review_steps(
    attempts: Iterable[PracticeAttempt], day_of: Callable[[str], date]
) -> Iterator[_ReviewStep]:
    """The rule. A wrong answer starts over. A right one counts when the question is due and no
    choice was removed; otherwise the days done stay as they are. The third one that counts
    clears the mistake.
    """

    miss_count = 0
    review: SpacedReview | None = None
    for attempt in attempts:
        day = day_of(attempt.created_at)
        effect: ReviewEffect | None = None
        if not attempt.is_correct:
            effect = ReviewEffect.NEW_MISTAKE if review is None else ReviewEffect.STARTED_OVER
            miss_count += 1
            review = SpacedReview(miss_count=miss_count, days_done=0, counted_on=day)
        elif review is not None:
            effect = _effect_of_right_answer(review, attempt, day)
            if effect is ReviewEffect.CLEARED:
                review = None
            elif effect is ReviewEffect.COUNTED:
                review = SpacedReview(
                    miss_count=miss_count, days_done=review.days_done + 1, counted_on=day
                )
            elif effect is not ReviewEffect.NOT_DUE:
                # The answer was shown before it or by its grade, so the day is over.
                review = review.with_answer_shown(day)
        yield _ReviewStep(attempt=attempt, effect=effect, review=review)


def _effect_of_right_answer(
    review: SpacedReview, attempt: PracticeAttempt, day: date
) -> ReviewEffect:
    if attempt.choice_removed is None:
        # Answered before reviews were spaced: one right answer cleared a mistake then,
        # and what was cleared stays cleared.
        return ReviewEffect.CLEARED
    # Several reasons can hold. Once the answer was shown, nothing else the learner does that
    # day would have counted, so it goes before a removed choice. While the question is not due
    # anyway, the look took nothing away and is not the reason.
    is_far_enough = review.is_far_enough(day)
    if is_far_enough and _was_shown_before(attempt, review, day):
        return ReviewEffect.ANSWER_SEEN
    if attempt.choice_removed:
        return ReviewEffect.CHOICE_REMOVED
    if not is_far_enough:
        return ReviewEffect.NOT_DUE
    if review.days_done + 1 == len(REVIEW_INTERVALS_IN_DAYS):
        return ReviewEffect.CLEARED
    return ReviewEffect.COUNTED


def _was_shown_before(attempt: PracticeAttempt, review: SpacedReview, day: date) -> bool:
    if attempt.answer_shown is None:
        # Answered before looks were recorded: what counted then still counts.
        return False
    return attempt.answer_shown or day in review.answer_shown_on
