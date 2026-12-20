"""Capture Runtime as the Source Library's text extraction for imports without a review."""

from __future__ import annotations

import logging
from collections.abc import Callable

from capture_runtime_client import CaptureTransportError

from cert_prep_contracts.sources import SourceKind

from cert_prep_backend.capture_integration.source_kind import to_capture_source_kind
from cert_prep_backend.capture_integration.application.messages import (
    REQUIREMENT_UNAVAILABLE_CODE,
    extraction_failure_message,
    requirement_not_ready_message,
)
from cert_prep_backend.capture_integration.application.ports import CapturePublication
from cert_prep_backend.capture_integration.infrastructure.coordinator import (
    CaptureRuntimeCanceledError,
    CaptureRuntimeJobError,
    CaptureRuntimeRequirementUnavailableError,
    CertPrepCaptureCoordinator,
)
from cert_prep_backend.capture_integration.infrastructure.persistence import (
    publish_capture_document,
)
from cert_prep_backend.platform.errors import (
    CaptureRequirementChecking,
    CaptureRequirementUnavailable,
    CaptureRuntimeUnavailable,
    SourceProcessingCanceledError,
)
from cert_prep_backend.source_library.application.errors import (
    SourceExtractionFailed,
)
from cert_prep_backend.source_library.domain.source import Source

logger = logging.getLogger(__name__)
_MEDIA_TYPES = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
}
# Language hints Capture's speech recognition is told for audio; the rest keep its Chinese default.
_CAPTURE_SPOKEN_LANGUAGES = {"ja": "ja", "en": "en"}


def capture_spoken_language(language_hint: str) -> str | None:
    """Capture's speech recognition assumes Chinese, so name only the other languages a hint
    states."""

    return _CAPTURE_SPOKEN_LANGUAGES.get(language_hint)


class CaptureSourceExtraction:
    """Runs one capture without a review, stores its result as the source's chunks, and
    deletes the runtime's copy. Capture errors become the Source Library's errors."""

    def __init__(
        self,
        coordinator: CertPrepCaptureCoordinator,
        *,
        publication: CapturePublication,
    ) -> None:
        self._coordinator = coordinator
        self._publication = publication

    def extract(
        self,
        *,
        project_id: str,
        source_id: str,
        operation_id: str,
        file_name: str,
        content: bytes,
        canonical_suffix: str,
        source_kind: SourceKind,
        sha256: str,
        language_hint: str,
        should_cancel: Callable[[], bool],
    ) -> Source:
        is_recording = source_kind == "recording"
        try:
            capture = self._coordinator.capture(
                operation_id=operation_id,
                file_name=file_name,
                content=content,
                media_type=_MEDIA_TYPES.get(canonical_suffix.lower(), "application/octet-stream"),
                source_kind=to_capture_source_kind(source_kind),
                target_language="zh-Hant" if is_recording else None,
                should_cancel=should_cancel,
                spoken_language=capture_spoken_language(language_hint) if is_recording else None,
            )
        except CaptureTransportError as error:
            raise CaptureRuntimeUnavailable("Capture Runtime is unavailable.") from error
        except CaptureRuntimeCanceledError as error:
            raise SourceProcessingCanceledError(str(error)) from error
        except CaptureRuntimeRequirementUnavailableError as error:
            # Cert stores and shows its own message. The runtime's requirement detail is a
            # diagnostic: it is logged here once and kept out of the stored error and of the
            # exception chain.
            logger.warning(
                "Capture Runtime requirement %s unavailable for operation %s (%s source): %s",
                error.requirement_id,
                operation_id,
                source_kind,
                error,
            )
            # A reuse check after an update is not a failure: the source can be retried.
            if error.is_reuse_check:
                raise CaptureRequirementChecking(
                    requirement_not_ready_message(source_kind, reuse_check=True)
                ) from None
            raise CaptureRequirementUnavailable(
                requirement_not_ready_message(source_kind, reuse_check=False)
            ) from None
        except CaptureRuntimeJobError as error:
            logger.warning(
                "Capture Runtime extraction failed for operation %s (%s source), "
                "code %s, stage %s: %s",
                operation_id,
                source_kind,
                error.code,
                error.stage,
                error,
            )
            message = extraction_failure_message(source_kind, error.code, error.stage)
            if error.code == REQUIREMENT_UNAVAILABLE_CODE:
                raise CaptureRequirementUnavailable(message, retryable=error.retryable) from None
            raise SourceExtractionFailed(message, retryable=error.retryable) from None

        source = publish_capture_document(
            project_id=project_id,
            source_id=source_id,
            operation_id=operation_id,
            source_kind=source_kind,
            expected_sha256=sha256,
            document=capture.document,
            runtime_version=capture.runtime_version,
            ocr_projection=capture.ocr_projection,
            publication=self._publication,
        )
        try:
            self._coordinator.delete(capture.capture_id)
        except Exception:
            logger.warning(
                "Validated Capture Runtime job could not be deleted after publication",
                extra={
                    "project_id": project_id,
                    "source_id": source_id,
                    "capture_id": capture.capture_id,
                },
            )
        return source


__all__ = ["CaptureSourceExtraction", "capture_spoken_language"]
