"""Errors the Source Library use cases raise besides the platform's shared ones."""

from __future__ import annotations

from cert_prep_backend.platform.errors import BackendError, ValidationError


class SourceTooLarge(ValidationError):
    """An upload went over its size limit while it was read."""


class SourceExtractionFailed(BackendError):
    """Extraction ran and failed; the operation records the extractor's message."""

    def __init__(self, message: str, *, retryable: bool | None = None) -> None:
        super().__init__(message)
        self.retryable = retryable


class TranslationUnusable(BackendError):
    """The model answered, but not with a translation."""


__all__ = ["SourceExtractionFailed", "SourceTooLarge", "TranslationUnusable"]
