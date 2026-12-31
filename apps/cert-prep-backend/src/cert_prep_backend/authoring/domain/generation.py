"""The Question Generation aggregate: background work that turns source chunks into questions.

A question generation job generates questions for one source chunk after a source is imported; a
manual generation generates questions for a whole source when the learner asks. Both can be
canceled until they start committing, and a cancellation that was requested wins over any
other ending.

Each transition returns the next state (the same object when nothing changes) or raises; the
storage writes the next state only while the record is still in the state it was decided from.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from enum import StrEnum
from typing import Any

__all__ = [
    "JOB_RETRYABLE_STATUSES",
    "JOB_TERMINAL_STATUSES",
    "OPERATION_TERMINAL_STATUSES",
    "QuestionGenerationJob",
    "QuestionGenerationJobStatus",
    "QuestionJobCanceledError",
    "QuestionJobNotCancellableError",
    "ManualQuestionGeneration",
    "ManualQuestionGenerationFailure",
    "ManualQuestionGenerationStatus",
    "all_jobs_ended",
]


class QuestionGenerationJobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    CANCEL_REQUESTED = "cancel_requested"
    CANCELED = "canceled"
    SUCCEEDED = "succeeded"
    SKIPPED_PROVIDER_UNAVAILABLE = "skipped_provider_unavailable"
    SKIPPED_MISSING_MODEL = "skipped_missing_model"
    FAILED = "failed"


class ManualQuestionGenerationStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    CANCEL_REQUESTED = "cancel_requested"
    CANCELED = "canceled"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class ManualQuestionGenerationFailure(StrEnum):
    """Why a manual generation failed, as far as the learner can do something about it."""

    MODEL_MISSING = "model_missing"
    MODEL_UNAVAILABLE = "model_unavailable"
    MODEL_TIMED_OUT = "model_timed_out"
    ANSWER_UNREADABLE = "answer_unreadable"
    UNEXPECTED = "unexpected"


JOB_TERMINAL_STATUSES = frozenset(
    {
        QuestionGenerationJobStatus.SUCCEEDED,
        QuestionGenerationJobStatus.SKIPPED_PROVIDER_UNAVAILABLE,
        QuestionGenerationJobStatus.SKIPPED_MISSING_MODEL,
        QuestionGenerationJobStatus.FAILED,
        QuestionGenerationJobStatus.CANCELED,
    }
)
# A job that ended without questions runs again once its blocker (model, provider) is gone.
JOB_RETRYABLE_STATUSES = frozenset(
    {
        QuestionGenerationJobStatus.SKIPPED_PROVIDER_UNAVAILABLE,
        QuestionGenerationJobStatus.SKIPPED_MISSING_MODEL,
        QuestionGenerationJobStatus.FAILED,
        QuestionGenerationJobStatus.CANCELED,
    }
)
OPERATION_TERMINAL_STATUSES = frozenset(
    {
        ManualQuestionGenerationStatus.CANCELED,
        ManualQuestionGenerationStatus.SUCCEEDED,
        ManualQuestionGenerationStatus.FAILED,
    }
)

_Job = QuestionGenerationJobStatus
_Operation = ManualQuestionGenerationStatus


class QuestionJobCanceledError(RuntimeError):
    """Raised when cancellation wins before a question job commit begins."""


class QuestionJobNotCancellableError(RuntimeError):
    """Raised after a question job has entered its atomic commit phase."""


@dataclass(frozen=True, slots=True)
class QuestionGenerationJob:
    """Generating the questions of one source chunk, once per chunk and strategy."""

    id: str
    project_id: str
    source_id: str
    chunk_id: str
    # The chunk's page; None for a time chunk, which has no page.
    page_number: int | None
    strategy: str
    status: QuestionGenerationJobStatus
    provider: str
    model: str
    effective_provider: str | None
    effective_model: str | None
    fallback_reason: str | None
    phase: str
    cancellable: bool
    generated_count: int
    retry_count: int
    last_error: str | None
    created_at: str
    updated_at: str

    @property
    def is_terminal(self) -> bool:
        return self.status in JOB_TERMINAL_STATUSES

    def should_run(self) -> bool:
        return self.status is _Job.PENDING

    def start(self, now: str) -> QuestionGenerationJob:
        """A pending job starts generating; any other job stays as it is."""

        if self.status is not _Job.PENDING:
            return self
        return replace(
            self,
            status=_Job.RUNNING,
            phase="generating",
            cancellable=True,
            generated_count=0,
            last_error=None,
            updated_at=now,
        )

    def cancel(self, now: str) -> QuestionGenerationJob:
        """A pending job is canceled at once; a running one is asked to stop."""

        if self.is_terminal or self.status is _Job.CANCEL_REQUESTED:
            return self
        if not self.cancellable:
            raise QuestionJobNotCancellableError(
                "Question generation is committing and can no longer be canceled."
            )
        if self.status is _Job.PENDING:
            return replace(
                self,
                status=_Job.CANCELED,
                phase="canceled",
                cancellable=False,
                last_error=None,
                updated_at=now,
            )
        return replace(
            self,
            status=_Job.CANCEL_REQUESTED,
            phase="canceling",
            cancellable=False,
            last_error=None,
            updated_at=now,
        )

    def begin_commit(self, now: str) -> QuestionGenerationJob:
        """Win the race against cancellation: from here the questions are committed."""

        if self.status is _Job.RUNNING and self.cancellable:
            return replace(self, phase="committing", cancellable=False, updated_at=now)
        self.ensure_not_canceled()
        if self.is_terminal:
            return self
        raise QuestionJobNotCancellableError("Question generation is not in a cancellable running phase.")

    def ensure_not_canceled(self) -> None:
        if self.status in {_Job.CANCEL_REQUESTED, _Job.CANCELED}:
            raise QuestionJobCanceledError("Question generation was canceled.")

    def acknowledge_cancellation(self, now: str) -> QuestionGenerationJob:
        return self._stop(_Job.CANCELED, last_error=None, now=now)

    def skip_for_missing_model(self, detail: str, now: str) -> QuestionGenerationJob:
        return self._stop(_Job.SKIPPED_MISSING_MODEL, last_error=detail, now=now)

    def skip_for_unavailable_provider(self, detail: str, now: str) -> QuestionGenerationJob:
        return self._stop(_Job.SKIPPED_PROVIDER_UNAVAILABLE, last_error=detail, now=now)

    def fail(self, detail: str, now: str) -> QuestionGenerationJob:
        return self._stop(_Job.FAILED, last_error=detail, now=now)

    def _stop(
        self, status: QuestionGenerationJobStatus, *, last_error: str | None, now: str
    ) -> QuestionGenerationJob:
        """End the job without questions; a requested cancellation wins, and a failure counts."""

        if self.is_terminal:
            return self
        if self.status is _Job.CANCEL_REQUESTED:
            status, last_error = _Job.CANCELED, None
        return replace(
            self,
            status=status,
            phase=_stopped_phase(status),
            cancellable=False,
            generated_count=0,
            last_error=last_error,
            retry_count=self.retry_count + 1 if status is _Job.FAILED else self.retry_count,
            updated_at=now,
        )


@dataclass(frozen=True, slots=True)
class ManualQuestionGeneration:
    """Generating questions for a whole source when the learner asks; one at a time."""

    id: str
    project_id: str
    source_id: str
    limit: int
    strategy: str
    status: ManualQuestionGenerationStatus
    phase: str
    cancellable: bool
    provider: str
    model: str
    effective_provider: str | None
    effective_model: str | None
    fallback_reason: str | None
    generated_count: int
    # Of the pages that this run works on; one that has no page to work on has none.
    pages_done: int
    pages_total: int
    unavailable_blocks: tuple[Mapping[str, Any], ...]
    error: ManualQuestionGenerationFailure | None
    created_at: str
    updated_at: str
    commit_started_at: str | None

    @classmethod
    def queue(
        cls,
        *,
        operation_id: str,
        project_id: str,
        source_id: str,
        limit: int,
        strategy: str,
        provider: str,
        model: str,
        now: str,
    ) -> ManualQuestionGeneration:
        """A new operation waits in the queue and can still be canceled."""

        return cls(
            id=operation_id,
            project_id=project_id,
            source_id=source_id,
            limit=limit,
            strategy=strategy,
            status=_Operation.QUEUED,
            phase="queued",
            cancellable=True,
            provider=provider,
            model=model,
            effective_provider=None,
            effective_model=None,
            fallback_reason=None,
            generated_count=0,
            pages_done=0,
            pages_total=0,
            unavailable_blocks=(),
            error=None,
            created_at=now,
            updated_at=now,
            commit_started_at=None,
        )

    @property
    def is_terminal(self) -> bool:
        return self.status in OPERATION_TERMINAL_STATUSES

    def start(self, now: str) -> ManualQuestionGeneration:
        """A queued operation starts generating; any other operation stays as it is."""

        if self.status is not _Operation.QUEUED:
            return self
        return replace(
            self,
            status=_Operation.RUNNING,
            phase="generating",
            cancellable=True,
            pages_done=0,
            pages_total=0,
            error=None,
            commit_started_at=None,
            updated_at=now,
        )

    def with_progress(self, pages_done: int, pages_total: int, now: str) -> ManualQuestionGeneration:
        """How far the running work is; a canceled or ended operation keeps its numbers."""

        if self.status is not _Operation.RUNNING:
            return self
        return replace(self, pages_done=pages_done, pages_total=pages_total, updated_at=now)

    def begin_commit(self, now: str) -> ManualQuestionGeneration:
        """Win the race against cancellation; committing again keeps its first start time."""

        if self.status is _Operation.RUNNING and self.cancellable:
            return replace(
                self,
                phase="committing",
                cancellable=False,
                commit_started_at=(
                    self.commit_started_at if self.commit_started_at is not None else now
                ),
                updated_at=now,
            )
        self.ensure_not_canceled()
        if self.is_terminal or self._is_committing:
            return self
        raise QuestionJobNotCancellableError(
            "Manual question generation is not in a cancellable running phase."
        )

    def ensure_not_canceled(self) -> None:
        if self.status in {_Operation.CANCEL_REQUESTED, _Operation.CANCELED}:
            raise QuestionJobCanceledError("Manual question generation was canceled.")

    def cancel(self, now: str) -> ManualQuestionGeneration:
        """A queued operation is canceled at once; a running one is asked to stop."""

        if self.status is _Operation.SUCCEEDED and self.commit_started_at is not None:
            raise QuestionJobNotCancellableError(
                "Manual question generation committed and can no longer be canceled."
            )
        if self.is_terminal or self.status is _Operation.CANCEL_REQUESTED:
            return self
        if not self.cancellable:
            raise QuestionJobNotCancellableError(
                "Manual question generation is committing and can no longer be canceled."
            )
        if self.status is _Operation.QUEUED:
            return replace(
                self,
                status=_Operation.CANCELED,
                phase="canceled",
                cancellable=False,
                error=None,
                updated_at=now,
            )
        return replace(
            self,
            status=_Operation.CANCEL_REQUESTED,
            phase="canceling",
            cancellable=False,
            error=None,
            updated_at=now,
        )

    def acknowledge_cancellation(self, now: str) -> ManualQuestionGeneration:
        return self._finish(_Operation.CANCELED, "canceled", error=None, now=now)

    def fail(self, failure: ManualQuestionGenerationFailure, now: str) -> ManualQuestionGeneration:
        return self._finish(_Operation.FAILED, "failed", error=failure, now=now)

    @property
    def _is_committing(self) -> bool:
        return (
            self.status is _Operation.RUNNING
            and self.phase == "committing"
            and not self.cancellable
            and self.commit_started_at is not None
        )

    def _finish(
        self,
        status: ManualQuestionGenerationStatus,
        phase: str,
        *,
        error: ManualQuestionGenerationFailure | None,
        now: str,
    ) -> ManualQuestionGeneration:
        """End the operation; a requested cancellation wins."""

        if self.is_terminal:
            return self
        if self.status is _Operation.CANCEL_REQUESTED:
            status, phase, error = _Operation.CANCELED, "canceled", None
        return replace(self, status=status, phase=phase, cancellable=False, error=error, updated_at=now)


def _stopped_phase(status: QuestionGenerationJobStatus) -> str:
    if status is _Job.SUCCEEDED:
        return "completed"
    if status is _Job.CANCELED:
        return "canceled"
    return "failed"


def all_jobs_ended(jobs: Sequence[QuestionGenerationJob]) -> bool:
    """A source's generation has ended once it has jobs and every one of them has ended."""

    return bool(jobs) and all(job.is_terminal for job in jobs)
