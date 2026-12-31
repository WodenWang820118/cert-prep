"""Errors the Source Library use cases raise besides the platform's shared ones."""

from __future__ import annotations

from cert_prep_backend.platform.errors import BackendError, ValidationError

_MEGABYTE = 1024 * 1024


class SourceTooLarge(ValidationError):
    """An upload went over its size limit while it was read."""

    code = "source_too_large"

    def __init__(self, max_bytes: int) -> None:
        limit_mb = round(max_bytes / _MEGABYTE, 1)
        super().__init__(
            f"This file is too large. The limit is {limit_mb:g} MB. Split it into smaller files."
        )
        self.details = {"limit_mb": limit_mb}


class SourceAlreadyAdded(BackendError):
    """The project has a source with the content of an upload."""

    def __init__(self, source_id: str, filename: str) -> None:
        super().__init__(f'This file is already in the project as "{filename}".')
        self.details = {"source_id": source_id, "filename": filename}


class SourceExtractionFailed(BackendError):
    """Extraction ran and failed; the operation records the extractor's message."""

    def __init__(self, message: str, *, retryable: bool | None = None) -> None:
        super().__init__(message)
        self.retryable = retryable


class TranslationUnusable(BackendError):
    """The model answered, but not with a translation."""


__all__ = [
    "SourceAlreadyAdded",
    "SourceExtractionFailed",
    "SourceTooLarge",
    "TranslationUnusable",
]
