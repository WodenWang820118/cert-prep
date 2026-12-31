from __future__ import annotations

from typing import Any


class BackendError(Exception):
    """Base exception for expected backend failures."""


class NotFoundError(BackendError):
    pass


class ValidationError(BackendError):
    """Input that is refused. An interface words the refusal from `code` and `details`."""

    code = "validation_error"
    details: dict[str, Any] | None = None


class InvalidSourceError(ValidationError):
    pass


class PasswordProtectedSourceError(InvalidSourceError):
    code = "source_password_protected"


class LanguageModelUnavailable(BackendError):
    """Ollama or its model is unavailable, or its response cannot be used."""


class CaptureRequirementUnavailable(BackendError):
    """The running Capture Runtime lacks the source's required capability."""

    def __init__(self, message: str, *, retryable: bool | None = None) -> None:
        super().__init__(message)
        self.retryable = retryable


class CaptureRequirementChecking(CaptureRequirementUnavailable):
    """Capture Runtime is re-checking an unchanged installed engine after an update.

    The check downloads nothing and is not a failure of the engine, so the source can be
    imported again once it ends.
    """

    def __init__(self, message: str) -> None:
        super().__init__(message, retryable=True)


class CaptureRuntimeUnavailable(BackendError):
    """The Capture Runtime cannot be reached."""


class InstallerUnavailable(BackendError):
    """An installer or download cannot run."""


class SourceOperationConflictError(BackendError):
    """Raised when an operation id or source already belongs to other work."""


class SourceProcessingCanceledError(BackendError):
    """Raised when canceled source work reaches a persistence checkpoint."""


class OperationNotCancellableError(BackendError):
    """Raised when work has entered a non-interruptible commit phase."""


class SourceOperationStateError(BackendError):
    """Raised when a source operation cannot perform the requested transition."""
