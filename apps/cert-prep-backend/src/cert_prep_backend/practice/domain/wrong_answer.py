"""Wrong answers and their review: which questions a learner still gets wrong."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date

from cert_prep_backend.practice.domain.attempt import AnswerLook, PracticeAttempt
from cert_prep_backend.practice.domain.session import PracticeQuestion
from cert_prep_backend.practice.domain.spaced_review import (
    LearnerCalendar,
    SpacedReview,
    review_after,
)
from cert_prep_contracts.questions import RationaleOrigin


@dataclass(frozen=True, slots=True)
class WrongAnswer:
    """A question to review until its right answers are spaced far enough apart, with what
    the learner chose the last time it was wrong."""

    attempt_id: str
    session_id: str
    question_id: str
    question: str
    choices: tuple[str, ...]
    selected_answer: str
    correct_answer: str | None
    rationale: str | None
    citation_page: int | None
    source_excerpt: str | None
    source_id: str | None
    created_at: str
    miss_count: int
    review_days_done: int
    next_review_on: date
    is_due: bool
    rationale_origin: RationaleOrigin | None = None
    answer_key_source: str | None = None
    citation_start_ms: int | None = None
    citation_end_ms: int | None = None
    passage: str | None = None

    @classmethod
    def under_review(
        cls, last_miss: AnsweredQuestion, review: SpacedReview, *, today: date
    ) -> WrongAnswer:
        attempt, question = last_miss.attempt, last_miss.question
        return cls(
            attempt_id=attempt.id,
            session_id=attempt.session_id,
            question_id=attempt.question_id,
            question=question.question,
            choices=question.choices,
            selected_answer=attempt.selected_answer,
            correct_answer=question.correct_answer,
            rationale=question.rationale,
            citation_page=question.citation_page,
            source_excerpt=question.source_excerpt,
            source_id=question.source_id,
            created_at=attempt.created_at,
            miss_count=review.miss_count,
            review_days_done=review.days_done,
            next_review_on=review.next_day(today),
            is_due=review.is_due(today),
            rationale_origin=question.rationale_origin,
            answer_key_source=question.answer_key_source,
            citation_start_ms=question.citation_start_ms,
            citation_end_ms=question.citation_end_ms,
            passage=question.passage,
        )

    def as_question(self) -> PracticeQuestion:
        """The question to ask again when the learner retries it."""

        return PracticeQuestion(
            id=self.question_id,
            question=self.question,
            choices=self.choices,
            correct_answer=self.correct_answer,
            rationale=self.rationale,
            rationale_origin=self.rationale_origin,
            citation_page=self.citation_page,
            source_excerpt=self.source_excerpt,
            source_id=self.source_id,
            answer_key_source=self.answer_key_source,
            citation_start_ms=self.citation_start_ms,
            citation_end_ms=self.citation_end_ms,
            passage=self.passage,
        )


@dataclass(frozen=True, slots=True)
class AnsweredQuestion:
    """One attempt with the question as it was asked; a project's answer history is a
    sequence of these, newest first."""

    attempt: PracticeAttempt
    question: PracticeQuestion


def current_wrong_answers(
    history: Sequence[AnsweredQuestion],
    looks: Iterable[AnswerLook],
    calendar: LearnerCalendar,
) -> tuple[WrongAnswer, ...]:
    """The mistakes of an answer history that are not cleared, the latest miss first."""

    attempts_by_question: defaultdict[str, list[PracticeAttempt]] = defaultdict(list)
    for answered in reversed(history):
        attempts_by_question[answered.attempt.question_id].append(answered.attempt)
    last_misses: dict[str, AnsweredQuestion] = {}
    for answered in history:
        if not answered.attempt.is_correct:
            last_misses.setdefault(answered.attempt.question_id, answered)
    reviews = {
        question_id: review_after(attempts_by_question[question_id], calendar.day_of)
        for question_id in last_misses
    }
    days_of_looks = {look.question_id: calendar.day_of(look.looked_at) for look in looks}
    mistakes: list[WrongAnswer] = []
    for question_id, last_miss in last_misses.items():
        review = reviews[question_id]
        if review is None:
            continue
        if question_id in days_of_looks:
            review = review.with_answer_shown(days_of_looks[question_id])
        mistakes.append(WrongAnswer.under_review(last_miss, review, today=calendar.today))
    return tuple(mistakes)
