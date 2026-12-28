"""When a mistake leaves the list: right answers on three days, further and further apart.

The rule is computed from the attempts every time. Nothing about it is stored, except in each
attempt whether a choice was removed before the answer.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date, timedelta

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

    @property
    def due_on(self) -> date:
        return self.counted_on + timedelta(days=REVIEW_INTERVALS_IN_DAYS[self.days_done])

    def is_due(self, day: date) -> bool:
        """Whether a right answer on this day counts.

        A day before the one last counted means that the computer's clock was ahead then and
        has been put back. Waiting for that day could take years, so the question is due.
        """

        return day >= self.due_on or day < self.counted_on

    def next_day(self, today: date) -> date:
        """The day the question is due; one that is overdue keeps the day it was due on."""

        return min(self.due_on, today) if self.is_due(today) else self.due_on


def review_after(
    attempts: Iterable[PracticeAttempt], day_of: Callable[[str], date]
) -> SpacedReview | None:
    """The review of one question after its attempts, oldest first; None when it is no mistake.

    A wrong answer starts over. A right one counts when the question is due and no choice was
    removed; otherwise it changes nothing. The third one that counts clears the mistake.
    """

    miss_count = 0
    review: SpacedReview | None = None
    for attempt in attempts:
        day = day_of(attempt.created_at)
        if not attempt.is_correct:
            miss_count += 1
            review = SpacedReview(miss_count=miss_count, days_done=0, counted_on=day)
        elif attempt.choice_removed is None:
            # Answered before reviews were spaced: one right answer cleared a mistake then,
            # and what was cleared stays cleared.
            review = None
        elif review is not None and not attempt.choice_removed and review.is_due(day):
            days_done = review.days_done + 1
            review = (
                SpacedReview(miss_count=miss_count, days_done=days_done, counted_on=day)
                if days_done < len(REVIEW_INTERVALS_IN_DAYS)
                else None
            )
    return review
