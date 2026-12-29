"""Use cases of the Practice and Review context, named after what the learner does."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
import secrets
from uuid import uuid4

from cert_prep_backend.platform.errors import NotFoundError, ValidationError
from cert_prep_backend.ai_providers.domain.provider import LLMProvider
from cert_prep_backend.practice.application.explanations import (
    ExplanationLanguage,
    WrongAnswerExplanation,
    explain_wrong_answer,
)
from cert_prep_backend.practice.application.learner_calendar import learner_calendar, local_day
from cert_prep_backend.practice.application.ports import PracticeRepository, PracticeStore
from cert_prep_backend.practice.domain.attempt import (
    AnswerLook,
    HelpBeforeAnswer,
    PracticeAttempt,
)
from cert_prep_backend.practice.domain.exceptions import (
    PracticeRuleViolation,
    PracticeSessionConflict,
)
from cert_prep_backend.practice.domain.same_passage import (
    OneMoreQuestion,
    passages_together,
    same_passage_question,
)
from cert_prep_backend.practice.domain.session import (
    SOURCE_REQUIRED_FOR_FULL_SOURCE_MESSAGE,
    PracticeQuestion,
    PracticeSession,
    PracticeSessionMode,
    QuestionSelection,
    select_questions,
)
from cert_prep_backend.practice.domain.spaced_review import ReviewedAnswer, reviewed_answers
from cert_prep_backend.practice.domain.wrong_answer import (
    WrongAnswer,
    current_wrong_answers,
)

__all__ = [
    "abandon_practice",
    "answer_question",
    "add_same_passage_question",
    "find_same_passage_question",
    "list_active_practice",
    "list_wrong_answers",
    "regrade_question",
    "request_explanation",
    "show_correct_answer",
    "start_practice",
    "view_practice",
]


@dataclass(frozen=True, slots=True)
class PracticeSessionDetails:
    """A session with the attempts made in it, and by their ids what they did to the reviews."""

    session: PracticeSession
    attempts: tuple[PracticeAttempt, ...]
    reviews: Mapping[str, ReviewedAnswer]


@dataclass(frozen=True, slots=True)
class GradedAnswer:
    """An attempt just made, and what it did to the review of its question, if that is a mistake."""

    attempt: PracticeAttempt
    review: ReviewedAnswer | None


@dataclass(frozen=True, slots=True)
class SubmittedAnswer:
    """What the learner sends for one question of a session."""

    question_id: str
    selected_answer: str
    choice_removed: bool = False


@dataclass(frozen=True, slots=True)
class QuestionRegrade:
    """How regrading one question changed the attempts stored for it."""

    question_id: str
    regraded_attempts: int
    latest_attempt_wrong: bool


def start_practice(
    store: PracticeStore,
    project_id: str,
    *,
    mode: PracticeSessionMode,
    source_id: str | None,
    question_count: int | None,
    random_seed: int | None,
    wrong_attempt_ids: Sequence[str] | None,
    now: str,
    new_seed: Callable[[], int] = lambda: secrets.randbits(63),
) -> PracticeSessionDetails:
    mode = PracticeSessionMode(mode)
    if mode is PracticeSessionMode.FULL_SOURCE and source_id is None:
        raise ValidationError(SOURCE_REQUIRED_FOR_FULL_SOURCE_MESSAGE)
    if mode is PracticeSessionMode.FULL_SOURCE:
        store.require_source(project_id, source_id)
    session_id = str(uuid4())
    with store.writing() as practice:
        _require_project(practice, project_id)
        _require_no_active_session(practice, project_id)
        if mode is PracticeSessionMode.REVIEW_RETRY:
            candidates = _retry_candidates(practice, project_id, wrong_attempt_ids, now=now)
        else:
            candidates = _playable_questions(
                practice,
                project_id,
                source_id=source_id if mode is PracticeSessionMode.FULL_SOURCE else None,
            )
        try:
            selection = select_questions(
                mode,
                [question.id for question in candidates],
                requested_count=question_count,
                random_seed=random_seed,
                source_id=source_id,
                new_seed=new_seed,
            )
        except PracticeRuleViolation as exc:
            raise ValidationError(str(exc)) from exc
        selection = _with_passages_together(practice, project_id, selection, candidates)
        practice.add_session(
            PracticeSession.start(
                session_id=session_id,
                project_id=project_id,
                mode=mode,
                selection=selection,
                candidates=candidates,
                now=now,
            )
        )
        return _details(practice, project_id, session_id)


def list_active_practice(store: PracticeStore, project_id: str) -> list[PracticeSession]:
    with store.reading() as practice:
        _require_project(practice, project_id)
        active = practice.active_session(project_id)
    return [] if active is None else [active]


def view_practice(store: PracticeStore, project_id: str, session_id: str) -> PracticeSessionDetails:
    with store.reading() as practice:
        return _details(practice, project_id, session_id)


def abandon_practice(
    store: PracticeStore, project_id: str, session_id: str, *, now: str
) -> PracticeSessionDetails:
    with store.writing() as practice:
        session = _session(practice, project_id, session_id)
        abandoned = session.abandon(now)
        if abandoned is not session:
            practice.save_status(abandoned)
        return _details(practice, project_id, session_id)


def answer_question(
    store: PracticeStore,
    project_id: str,
    session_id: str,
    answer: SubmittedAnswer,
    *,
    now: str,
) -> GradedAnswer:
    attempt_id = str(uuid4())
    with store.writing() as practice:
        session = _session(practice, project_id, session_id)
        session.ensure_accepts_answers()
        question = practice.question_for_answer(session, answer.question_id)
        if question is None:
            raise NotFoundError("Playable question not found.")
        look = practice.last_look(project_id, question.id)
        try:
            attempt = session.answer(
                attempt_id=attempt_id,
                question=question,
                selected_answer=answer.selected_answer,
                now=now,
                help_before=HelpBeforeAnswer(
                    choice_removed=answer.choice_removed,
                    answer_shown=look is not None and local_day(look.looked_at) == local_day(now),
                ),
            )
        except PracticeRuleViolation as exc:
            raise ValidationError(str(exc)) from exc
        practice.add_attempt(attempt)
        completed = session.complete_if_all_answered(practice.answered_question_ids(session), now)
        if completed is not session:
            practice.save_status(completed)
        reviews = _reviews(practice, project_id, [question.id])
    return GradedAnswer(attempt=attempt, review=reviews.get(attempt.id))


def regrade_question(store: PracticeStore, project_id: str, question_id: str) -> QuestionRegrade:
    """Re-evaluate every stored attempt of one question against its current answer key."""

    with store.writing() as practice:
        _require_project(practice, project_id)
        question = practice.current_question(project_id, question_id)
        if question is None:
            raise NotFoundError("Question not found.")
        attempts = practice.attempts_for_question(project_id, question_id)
        regraded = [attempt.regraded(question.correct_answer) for attempt in attempts]
        changed = [
            updated
            for original, updated in zip(attempts, regraded, strict=True)
            if updated is not original
        ]
        if changed:
            practice.save_attempt_grades(changed)
        practice.refresh_snapshot_keys(project_id, question)
        latest_attempt_wrong = bool(regraded) and not regraded[-1].is_correct
    return QuestionRegrade(
        question_id=question.id,
        regraded_attempts=len(changed),
        latest_attempt_wrong=latest_attempt_wrong,
    )


def find_same_passage_question(
    store: PracticeStore, project_id: str, session_id: str, question_id: str
) -> OneMoreQuestion | None:
    """One more question from the passage of a question of this session; None is a normal answer."""

    with store.reading() as practice:
        session = _session(practice, project_id, session_id)
        return _same_passage_question(practice, session, question_id)


def add_same_passage_question(
    store: PracticeStore, project_id: str, session_id: str, question_id: str, *, now: str
) -> PracticeSessionDetails:
    """Ask that question in this session, right after the other one; without one, nothing changes."""

    with store.writing() as practice:
        session = _session(practice, project_id, session_id)
        session.ensure_accepts_answers()
        found = _same_passage_question(practice, session, question_id)
        if found is not None:
            added = found.question
            # A session that was completed becomes active again, so no other one may be.
            _require_no_active_session(practice, project_id, except_for=session_id)
            practice.save_added_question(
                session.with_question_after(question_id, added), added, now=now
            )
        return _details(practice, project_id, session_id)


def list_wrong_answers(
    store: PracticeStore, project_id: str, *, now: str
) -> tuple[WrongAnswer, ...]:
    with store.reading() as practice:
        _require_project(practice, project_id)
        return _current_wrong_answers(practice, project_id, now=now)


def show_correct_answer(
    store: PracticeStore, project_id: str, attempt_id: str, *, now: str
) -> WrongAnswer:
    """Record that the learner looks at the answer of a mistake: a right answer does not count
    any more that day. Returns the mistake as it is then."""

    with store.writing() as practice:
        _require_project(practice, project_id)
        answered = practice.answered_question(project_id, attempt_id)
        if answered is None or answered.attempt.is_correct:
            raise NotFoundError("Wrong answer not found.")
        question_id = answered.attempt.question_id
        practice.save_look(project_id, AnswerLook(question_id=question_id, looked_at=now))
        # By its question: it may have been missed again since the learner saw the list.
        mistakes = _current_wrong_answers(practice, project_id, now=now)
        mistake = next((item for item in mistakes if item.question_id == question_id), None)
        if mistake is None:
            raise NotFoundError("Wrong answer not found.")
        return mistake


def request_explanation(
    store: PracticeStore,
    provider: LLMProvider,
    project_id: str,
    attempt_id: str,
    *,
    language: ExplanationLanguage,
) -> WrongAnswerExplanation:
    """Explain the question of one wrong answer, also after its mistake is cleared: the learner
    may ask right after the right answer that cleared it."""

    with store.reading() as practice:
        _require_project(practice, project_id)
        answered = practice.answered_question(project_id, attempt_id)
    if answered is None or answered.attempt.is_correct:
        raise NotFoundError("Wrong answer not found.")
    return explain_wrong_answer(provider, answered, language)


def _require_project(practice: PracticeRepository, project_id: str) -> None:
    if not practice.project_exists(project_id):
        raise NotFoundError("Project not found.")


def _require_no_active_session(
    practice: PracticeRepository, project_id: str, *, except_for: str | None = None
) -> None:
    active = practice.active_session(project_id)
    if active is not None and active.id != except_for:
        raise PracticeSessionConflict(
            "active_session_exists",
            "An active practice session already exists for this project.",
            active_session=active,
        )


def _with_passages_together(
    practice: PracticeRepository,
    project_id: str,
    selection: QuestionSelection,
    candidates: Sequence[PracticeQuestion],
) -> QuestionSelection:
    """The same questions; those about one passage follow each other as in the source."""

    by_id = {question.id: question for question in candidates}
    selected = [by_id[question_id] for question_id in selection.question_ids]
    sources = dict.fromkeys(
        question.source_id
        for question in selected
        if question.passage is not None and question.source_id is not None
    )
    source_order = [
        question.id
        for source_id in sources
        for question in practice.source_questions(project_id, source_id=source_id)
    ]
    asked = passages_together(selected, source_order)
    return replace(selection, question_ids=tuple(question.id for question in asked))


def _same_passage_question(
    practice: PracticeRepository, session: PracticeSession, question_id: str
) -> OneMoreQuestion | None:
    question = next((item for item in session.questions if item.id == question_id), None)
    if question is None:
        raise NotFoundError("Question not found in this practice session.")
    if question.source_id is None:
        return None
    return same_passage_question(
        question,
        practice.source_questions(session.project_id, source_id=question.source_id),
        practice.answer_history(session.project_id),
        excluded_ids=session.question_ids,
    )


def _session(practice: PracticeRepository, project_id: str, session_id: str) -> PracticeSession:
    session = practice.session(project_id, session_id)
    if session is None:
        raise NotFoundError("Practice session not found.")
    return session


def _details(practice: PracticeRepository, project_id: str, session_id: str) -> PracticeSessionDetails:
    session = _session(practice, project_id, session_id)
    attempts = tuple(practice.attempts_of(session))
    answered_ids = dict.fromkeys(attempt.question_id for attempt in attempts)
    return PracticeSessionDetails(
        session=session,
        attempts=attempts,
        reviews=_reviews(practice, project_id, answered_ids),
    )


def _reviews(
    practice: PracticeRepository, project_id: str, question_ids: Iterable[str]
) -> dict[str, ReviewedAnswer]:
    reviews: dict[str, ReviewedAnswer] = {}
    for question_id in question_ids:
        attempts = practice.attempts_for_question(project_id, question_id)
        reviews.update(reviewed_answers(attempts, local_day))
    return reviews


def _current_wrong_answers(
    practice: PracticeRepository, project_id: str, *, now: str
) -> tuple[WrongAnswer, ...]:
    return current_wrong_answers(
        practice.answer_history(project_id),
        practice.last_looks(project_id),
        learner_calendar(now),
    )


def _playable_questions(
    practice: PracticeRepository, project_id: str, *, source_id: str | None
) -> list[PracticeQuestion]:
    questions = practice.source_questions(project_id, source_id=source_id)
    return [question for question in questions if question.is_playable()]


def _retry_candidates(
    practice: PracticeRepository,
    project_id: str,
    wrong_attempt_ids: Sequence[str] | None,
    *,
    now: str,
) -> list[PracticeQuestion]:
    current = list(_current_wrong_answers(practice, project_id, now=now))
    if wrong_attempt_ids is None:
        current = [wrong_answer for wrong_answer in current if wrong_answer.is_due]
    else:
        by_attempt_id = {wrong_answer.attempt_id: wrong_answer for wrong_answer in current}
        try:
            current = [by_attempt_id[attempt_id] for attempt_id in dict.fromkeys(wrong_attempt_ids)]
        except KeyError as exc:
            raise ValidationError(
                "Wrong attempt ids must refer to current wrong answers in this project."
            ) from exc
    if not current:
        raise ValidationError("No wrong answers are due for review.")
    return [wrong_answer.as_question() for wrong_answer in current]
