"""What the Practice and Review use cases need from storage and from other contexts."""

from __future__ import annotations

from collections.abc import Sequence
from contextlib import AbstractContextManager
from dataclasses import dataclass
from typing import Protocol

from cert_prep_backend.practice.domain.attempt import AnswerLook, PracticeAttempt
from cert_prep_backend.practice.domain.session import PracticeQuestion, PracticeSession
from cert_prep_backend.practice.domain.wrong_answer import AnsweredQuestion
from cert_prep_contracts.questions import RationaleOrigin


@dataclass(frozen=True, slots=True)
class PracticeSourceQuestion:
    """A question from Question Authoring as read by Practice."""

    id: str
    choices: tuple[str, ...]
    correct_answer: str | None
    question: str
    rationale: str | None
    rationale_origin: RationaleOrigin | None
    citation_page: int | None
    source_excerpt: str | None
    source_id: str | None
    answer_key_source: str | None
    citation_start_ms: int | None = None
    citation_end_ms: int | None = None
    passage: str | None = None

    def __post_init__(self) -> None:
        object.__setattr__(self, "choices", tuple(self.choices))

    def as_question(self) -> PracticeQuestion:
        return PracticeQuestion(
            id=self.id,
            choices=self.choices,
            correct_answer=self.correct_answer,
            question=self.question,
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


class StudyProjects(Protocol):
    """Whether a study project exists. Study Projects owns that fact."""

    def exists(self, project_id: str) -> bool: ...


class ProjectSources(Protocol):
    """Whether a source belongs to a project. Source Library owns that fact."""

    def require(self, project_id: str, source_id: str) -> None:
        """NotFoundError unless the source belongs to the project."""
        ...


class PracticeQuestions(Protocol):
    """Questions practice reads, mapped out of Question Authoring."""

    def for_source(
        self, project_id: str, *, source_id: str | None
    ) -> list[PracticeSourceQuestion]:
        """Questions of the project (by id), or of one source (in source order)."""
        ...

    def current(self, project_id: str, question_id: str) -> PracticeSourceQuestion | None:
        """The project's current question, or None when it is gone."""
        ...

    def current_many(
        self, project_id: str, question_ids: Sequence[str]
    ) -> list[PracticeSourceQuestion]:
        """The project's current questions for these ids; ids with no question are absent."""
        ...


class PracticeRepository(Protocol):
    """Practice data inside one unit of work."""

    def project_exists(self, project_id: str) -> bool: ...

    def active_session(self, project_id: str) -> PracticeSession | None:
        """The project's newest active session, without its questions."""
        ...

    def source_questions(
        self, project_id: str, *, source_id: str | None
    ) -> list[PracticeQuestion]:
        """Questions of the project (by id), or of one source (in source order)."""
        ...

    def answer_history(self, project_id: str) -> list[AnsweredQuestion]:
        """Every attempt with its question as asked, the last one made first."""
        ...

    def answered_question(self, project_id: str, attempt_id: str) -> AnsweredQuestion | None:
        """One attempt with its question as asked."""
        ...

    def add_session(self, session: PracticeSession) -> None: ...

    def save_added_question(
        self, session: PracticeSession, question: PracticeQuestion, *, now: str
    ) -> None:
        """Store a session that got one more question, with the snapshot of that question."""
        ...

    def session(self, project_id: str, session_id: str) -> PracticeSession | None:
        """A session with its question snapshot."""
        ...

    def attempts_of(self, session: PracticeSession) -> list[PracticeAttempt]: ...

    def question_for_answer(
        self, session: PracticeSession, question_id: str
    ) -> PracticeQuestion | None:
        """The session's snapshot of a question, else the question if it is playable."""
        ...

    def add_attempt(self, attempt: PracticeAttempt) -> None: ...

    def last_looks(self, project_id: str) -> list[AnswerLook]:
        """The last look at the answer of each question that had one."""
        ...

    def last_look(self, project_id: str, question_id: str) -> AnswerLook | None: ...

    def save_look(self, project_id: str, look: AnswerLook) -> None:
        """Store a look at an answer in place of the one before."""
        ...

    def current_question(self, project_id: str, question_id: str) -> PracticeQuestion | None:
        """The project's current question of a question, including its answer key."""
        ...

    def attempts_for_question(self, project_id: str, question_id: str) -> list[PracticeAttempt]:
        """Every stored attempt of one question, the last one made last."""
        ...

    def save_attempt_grades(self, attempts: list[PracticeAttempt]) -> None:
        """Store is_correct for attempts whose grade changed."""
        ...

    def refresh_snapshot_keys(self, project_id: str, question: PracticeQuestion) -> int:
        """Copy the question's current key and explanation into the session snapshots that show
        the same question text and choices. Snapshots of an edited question keep what was shown."""
        ...

    def answered_question_ids(self, session: PracticeSession) -> set[str]: ...

    def save_status(self, session: PracticeSession) -> None:
        """Store a completed or abandoned session that was still active."""
        ...


class PracticeStore(Protocol):
    def writing(self) -> AbstractContextManager[PracticeRepository]:
        """A unit of work that holds the write lock until it ends."""
        ...

    def reading(self) -> AbstractContextManager[PracticeRepository]: ...

    def require_source(self, project_id: str, source_id: str) -> None:
        """NotFoundError unless the source belongs to the project."""
        ...
