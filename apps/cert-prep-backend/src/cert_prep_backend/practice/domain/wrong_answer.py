"""Wrong answers and their review: which questions a learner still gets wrong."""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from cert_prep_backend.practice.domain.attempt import PracticeAttempt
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
        )


@dataclass(frozen=True, slots=True)
class AnsweredQuestion:
    """One attempt with the question as it was asked; a project's answer history is a
    sequence of these, newest first."""

    attempt: PracticeAttempt
    question: PracticeQuestion


def current_wrong_answers(
    history: Sequence[AnsweredQuestion], calendar: LearnerCalendar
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
    return tuple(
        WrongAnswer.under_review(last_miss, review, today=calendar.today)
        for question_id, last_miss in last_misses.items()
        if (review := reviews[question_id]) is not None
    )


@dataclass(frozen=True, slots=True)
class RepeatedMiss:
    """A question answered wrong more than once."""

    question_id: str
    question: str
    source_id: str | None
    citation_page: int | None
    source_excerpt: str | None
    miss_count: int
    last_wrong_at: str
    citation_start_ms: int | None = None
    citation_end_ms: int | None = None


@dataclass(frozen=True, slots=True)
class WrongAnswerCluster:
    """Wrong answers grouped by the source page they come from."""

    source_id: str | None
    citation_page: int | None
    current_wrong_count: int
    cleared_count: int
    last_wrong_at: str | None


@dataclass(frozen=True, slots=True)
class WrongAnswerSummary:
    """How a learner is doing with the questions they got wrong. A question is cleared
    once its review is done."""

    current_wrong_count: int
    cleared_count: int
    last_wrong_date: str | None
    repeated_misses: tuple[RepeatedMiss, ...]
    clusters: tuple[WrongAnswerCluster, ...]

    @classmethod
    def from_history(
        cls, history: Sequence[AnsweredQuestion], calendar: LearnerCalendar
    ) -> WrongAnswerSummary:
        wrong = [answered for answered in history if not answered.attempt.is_correct]
        current = current_wrong_answers(history, calendar)
        wrong_count_by_question = Counter(answered.attempt.question_id for answered in wrong)
        last_wrong_by_question: dict[str, str] = {}
        questions: dict[str, PracticeQuestion] = {}
        for answered in wrong:
            last_wrong_by_question.setdefault(answered.attempt.question_id, answered.attempt.created_at)
            questions.setdefault(answered.attempt.question_id, answered.question)

        cleared_question_ids = set(questions) - {item.question_id for item in current}
        return cls(
            current_wrong_count=len(current),
            cleared_count=len(cleared_question_ids),
            last_wrong_date=wrong[0].attempt.created_at if wrong else None,
            repeated_misses=_repeated_misses(wrong_count_by_question, questions, last_wrong_by_question),
            clusters=_clusters(current, cleared_question_ids, questions, last_wrong_by_question),
        )


def _repeated_misses(
    wrong_count_by_question: Counter[str],
    questions: dict[str, PracticeQuestion],
    last_wrong_by_question: dict[str, str],
) -> tuple[RepeatedMiss, ...]:
    repeated = [
        RepeatedMiss(
            question_id=question_id,
            question=questions[question_id].question,
            source_id=questions[question_id].source_id,
            citation_page=questions[question_id].citation_page,
            source_excerpt=questions[question_id].source_excerpt,
            miss_count=miss_count,
            last_wrong_at=last_wrong_by_question[question_id],
            citation_start_ms=questions[question_id].citation_start_ms,
            citation_end_ms=questions[question_id].citation_end_ms,
        )
        for question_id, miss_count in wrong_count_by_question.items()
        if miss_count > 1 and question_id in questions
    ]
    return tuple(
        sorted(repeated, key=lambda item: (-item.miss_count, item.last_wrong_at, item.question_id))
    )


def _clusters(
    current: tuple[WrongAnswer, ...],
    cleared_question_ids: set[str],
    questions: dict[str, PracticeQuestion],
    last_wrong_by_question: dict[str, str],
) -> tuple[WrongAnswerCluster, ...]:
    counts: defaultdict[tuple[str | None, int | None], dict] = defaultdict(
        lambda: {"current": 0, "cleared": 0, "last_wrong_at": None}
    )
    for wrong_answer in current:
        cluster = counts[(wrong_answer.source_id, wrong_answer.citation_page)]
        cluster["current"] += 1
        cluster["last_wrong_at"] = _latest(cluster["last_wrong_at"], wrong_answer.created_at)
    for question_id in cleared_question_ids:
        question = questions.get(question_id)
        if question is None:
            continue
        cluster = counts[(question.source_id, question.citation_page)]
        cluster["cleared"] += 1
        cluster["last_wrong_at"] = _latest(cluster["last_wrong_at"], last_wrong_by_question[question_id])
    clusters = [
        WrongAnswerCluster(
            source_id=source_id,
            citation_page=citation_page,
            current_wrong_count=cluster["current"],
            cleared_count=cluster["cleared"],
            last_wrong_at=cluster["last_wrong_at"],
        )
        for (source_id, citation_page), cluster in counts.items()
    ]
    return tuple(
        sorted(
            clusters,
            key=lambda item: (
                item.source_id or "",
                item.citation_page if item.citation_page is not None else -1,
            ),
        )
    )


def _latest(current: str | None, candidate: str) -> str:
    if current is None or candidate > current:
        return candidate
    return current
