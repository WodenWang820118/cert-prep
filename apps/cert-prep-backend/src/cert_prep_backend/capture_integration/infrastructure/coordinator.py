"""Host-mode orchestration for Capture Runtime v2 streaming operations."""

from __future__ import annotations

from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass
import json
import os
from time import monotonic, sleep
from uuid import UUID, uuid5

import httpx
from pydantic import ValidationError

from capture_runtime_client import (
    CaptureDocument,
    CaptureEvent,
    CaptureOperation,
    CaptureRequirementId,
    CaptureSourceKind,
    CaptureTransportError,
    PartialCapture,
    RawCapture,
    RuntimeInstallKind,
    RuntimeRequirementStatus,
    RuntimeRequirement,
    CaptureStatus,
    CaptureEventType,
)
from cert_prep_backend.capture_integration.infrastructure.client import (
    CaptureRuntimeClient,
    CaptureRuntimeCompatibilityError,
    CaptureRuntimeProtocolError,
    CaptureResult,
    CaptureUpload,
)
from cert_prep_backend.capture_integration.infrastructure.review import reviewed_text_overrides
from cert_prep_backend.capture_integration.infrastructure.host_models import CaptureReview
from cert_prep_backend.capture_integration.infrastructure.structuring import (
    CaptureStructuringCanceledError,
    CaptureStructuringTimeoutError,
    CertPrepCaptureStructuringAdapter,
)


_IDEMPOTENCY_NAMESPACE = UUID("518ad006-a998-4b4b-b0fb-9be26b4447ac")
_SOURCE_REQUIREMENTS: dict[
    CaptureSourceKind,
    tuple[CaptureRequirementId, str],
] = {
    CaptureSourceKind.PDF: ("text-recognition", "Text recognition"),
    CaptureSourceKind.IMAGE: ("text-recognition", "Text recognition"),
    CaptureSourceKind.RECORDING: ("speech-recognition", "Speech recognition"),
}
_TERMINAL_STATUSES = {
    CaptureStatus.COMPLETED,
    CaptureStatus.FAILED,
    CaptureStatus.CANCELLED,
}
_TERMINAL_EVENTS = {
    CaptureEventType.COMPLETED,
    CaptureEventType.FAILED,
    CaptureEventType.CANCELLED,
}


class CaptureRuntimeJobError(RuntimeError):
    """The sidecar reached a terminal non-success state."""

    def __init__(self, operation: CaptureOperation, *, message: str | None = None) -> None:
        runtime_message = (
            operation.error.message
            if operation.error is not None
            else "Capture Runtime operation failed."
        )
        super().__init__(message if message is not None else runtime_message)
        self.capture_id = operation.capture_id
        self.last_event_sequence = operation.last_event_sequence
        self.code = operation.error.code if operation.error is not None else None
        self.retryable = operation.error is not None and operation.error.retryable is True
        self.stage = (
            operation.error.stage
            if operation.error is not None and operation.error.stage is not None
            else operation.status.value
        )


class CaptureRuntimeCanceledError(RuntimeError):
    """The host operation was cancelled while Capture Runtime was active."""


class CaptureRuntimeRequirementUnavailableError(RuntimeError):
    """A source dependency is not ready, so no sidecar operation was admitted."""

    def __init__(
        self,
        *,
        source_kind: CaptureSourceKind,
        requirement_id: CaptureRequirementId,
        display_name: str,
        status: RuntimeRequirementStatus | None,
        detail: str | None,
        install_kind: RuntimeInstallKind | None = None,
    ) -> None:
        requirement_detail = (
            detail.strip()
            if detail is not None and detail.strip()
            else "The runtime requirement is unavailable."
        )
        super().__init__(f"{display_name} is unavailable. {requirement_detail}")
        self.source_kind = source_kind
        self.requirement_id = requirement_id
        self.status = status
        self.install_kind = install_kind

    @property
    def is_reuse_check(self) -> bool:
        """The runtime is re-checking an unchanged installed engine; it downloads nothing."""

        return (
            self.status is RuntimeRequirementStatus.INSTALLABLE
            and self.install_kind is RuntimeInstallKind.REUSE
        )


class CaptureRuntimeTimeoutError(RuntimeError):
    """Capture Runtime did not reach the required state before the host deadline."""


class CaptureRuntimeStateUnknownError(RuntimeError):
    """The host could not confirm the sidecar state after an ambiguous request."""

    def __init__(self, capture_id: str, message: str) -> None:
        super().__init__(message)
        self.capture_id = capture_id


@dataclass(frozen=True, slots=True)
class CaptureRunResult:
    capture_id: str
    last_event_sequence: int
    raw: RawCapture
    document: CaptureDocument
    runtime_version: str
    ocr_projection: object | None = None


class CertPrepCaptureCoordinator:
    """Drive extraction via replayable SSE and host structuring synchronously."""

    def __init__(
        self,
        *,
        client: CaptureRuntimeClient,
        structurer: CertPrepCaptureStructuringAdapter,
        reconciliation_interval_seconds: float = 0.1,
        timeout_seconds: float = 900,
        clock: Callable[[], float] = monotonic,
        sleeper: Callable[[float], None] = sleep,
    ) -> None:
        if reconciliation_interval_seconds <= 0:
            raise ValueError("Capture Runtime reconciliation interval must be positive")
        if timeout_seconds <= 0:
            raise ValueError("Capture Runtime timeout must be positive")
        self._client = client
        self._structurer = structurer
        self._reconciliation_interval_seconds = reconciliation_interval_seconds
        self._timeout_seconds = timeout_seconds
        self._clock = clock
        self._sleeper = sleeper

    def capture(
        self,
        *,
        operation_id: str,
        file_name: str,
        content: bytes,
        media_type: str,
        source_kind: CaptureSourceKind | str,
        target_language: str | None,
        should_cancel: Callable[[], bool],
        spoken_language: str | None = None,
    ) -> CaptureRunResult:
        operation = self.begin_capture(
            operation_id=operation_id,
            file_name=file_name,
            content=content,
            media_type=media_type,
            source_kind=source_kind,
            target_language=target_language,
            should_cancel=should_cancel,
            spoken_language=spoken_language,
        )
        if operation.status is CaptureStatus.COMPLETED:
            return self.read_completed_capture(operation.capture_id)
        return self.confirm_capture(
            operation_id=operation_id,
            capture_id=operation.capture_id,
            target_language=target_language,
            review=None,
            should_cancel=should_cancel,
        )

    def begin_capture(
        self,
        *,
        operation_id: str,
        file_name: str,
        content: bytes,
        media_type: str,
        source_kind: CaptureSourceKind | str,
        target_language: str | None,
        should_cancel: Callable[[], bool],
        on_started: Callable[[CaptureOperation], None] | None = None,
        spoken_language: str | None = None,
    ) -> CaptureOperation:
        kind = CaptureSourceKind(source_kind)
        ready = self._client.handshake()
        capture_kinds = ready.capabilities.capture_kinds
        if not isinstance(capture_kinds, list) or kind.value not in capture_kinds:
            raise CaptureRuntimeCompatibilityError(
                f"Capture Runtime does not support {kind.value.upper()} capture."
            )
        ready = self._refresh_missing_ocr_preflight(kind, ready)
        try:
            self._assert_ocr_compute_preflight(kind, ready)
        except CaptureRuntimeCompatibilityError as preflight_error:
            # Capture Runtime reports no OCR compute preflight until its OCR
            # worker is installed. Name the missing requirement when that is
            # the cause; a ready requirement leaves the compatibility error,
            # and so does a requirements read that fails.
            try:
                self._assert_source_requirement_ready(kind)
            except CaptureRuntimeRequirementUnavailableError:
                raise
            except Exception as requirements_error:
                raise preflight_error from requirements_error
            raise
        self._assert_source_requirement_ready(kind)
        if should_cancel():
            raise CaptureRuntimeCanceledError("Document processing was cancelled.")
        pdf_page_numbers = _acceptance_pdf_page_numbers(kind)
        operation = self._client.start_capture(
            CaptureUpload(
                file_name=file_name,
                content=content,
                media_type=media_type,
                pdf_page_numbers=pdf_page_numbers,
                spoken_language=spoken_language,
            ),
            source_kind=kind,
            client_request_id=operation_id,
            target_language=target_language,
        )
        if on_started is not None:
            on_started(operation)
        deadline = self._clock() + self._timeout_seconds
        return self._wait_for_extraction(
            operation,
            deadline=deadline,
            should_cancel=should_cancel,
        )

    def structure_capture(
        self,
        *,
        operation_id: str,
        capture_id: str,
        target_language: str | None,
        review: CaptureReview | None,
        should_cancel: Callable[[], bool],
    ) -> CaptureDocument:
        deadline = self._clock() + self._timeout_seconds
        raw = self._client.get_raw(capture_id)
        if review is not None:
            reviewed_text_overrides(raw, review)
        try:
            structure_kwargs: dict[str, object] = {
                "target_language": target_language,
                "should_cancel": should_cancel,
                "deadline": deadline,
                "monotonic_clock": self._clock,
            }
            if isinstance(self._structurer, CertPrepCaptureStructuringAdapter):
                structure_kwargs.update(
                    {
                        "capture_id": capture_id,
                        "operation_id": operation_id,
                        "review_overrides": (
                            reviewed_text_overrides(raw, review) if review is not None else None
                        ),
                    }
                )
            candidate = self._structurer.structure(raw, **structure_kwargs)
            document = _capture_document(candidate)
            if review is None:
                return document
            overrides = reviewed_text_overrides(raw, review)
            if not overrides:
                return document
            payload = document.model_dump(mode="json", by_alias=True)
            blocks = payload["blocks"]
            if not isinstance(blocks, list):
                raise CaptureRuntimeProtocolError(
                    "Host structuring candidate has an invalid block projection"
                )
            for block in blocks:
                if not isinstance(block, dict):
                    raise CaptureRuntimeProtocolError(
                        "Host structuring candidate has an invalid block projection"
                    )
                source_segment_id = block.get("sourceSegmentId")
                if isinstance(source_segment_id, str) and source_segment_id in overrides:
                    block["targetText"] = overrides[source_segment_id]
            payload["targetText"] = "\n".join(
                str(block["targetText"])
                for block in blocks
                if isinstance(block, dict)
            )
            return CaptureDocument.model_validate(payload)
        except CaptureStructuringCanceledError as error:
            self._cancel(capture_id)
            raise CaptureRuntimeCanceledError("Document processing was cancelled.") from error
        except CaptureStructuringTimeoutError as error:
            self._cancel(capture_id)
            raise CaptureRuntimeTimeoutError("Capture Runtime operation timed out.") from error
        except Exception:
            raise

    def commit_capture(
        self,
        *,
        operation_id: str,
        capture_id: str,
        candidate: CaptureDocument | str | bytes | Mapping[str, object],
        should_cancel: Callable[[], bool],
    ) -> CaptureRunResult:
        document = _capture_document(candidate)
        if should_cancel():
            self._cancel(capture_id)
            raise CaptureRuntimeCanceledError("Document processing was cancelled.")
        return self._read_completed_capture(capture_id, candidate=document)

    def read_completed_capture(self, capture_id: str) -> CaptureRunResult:
        capture = self._read_completed_capture(capture_id)
        if capture.document.blocks or capture.raw.segments or capture.raw.source_text:
            raise CaptureRuntimeProtocolError(
                "Capture Runtime completed host extraction before structuring non-empty content."
            )
        return capture

    def _read_completed_capture(
        self, capture_id: str, *, candidate: CaptureDocument | None = None
    ) -> CaptureRunResult:
        result = self._client.get_result(capture_id)
        if result.operation.status is not CaptureStatus.COMPLETED:
            raise CaptureRuntimeProtocolError(
                "Capture Runtime result is not attached to a completed operation"
            )
        ocr_projection = None
        if _is_ocr_source(result.raw.source.media_type):
            ocr_projection = self._client.get_ocr(capture_id)
            _validate_ocr_projection(
                ocr_projection,
                capture_id=capture_id,
                raw=result.raw,
            )
        runtime_version = (
            getattr(ocr_projection, "runtime_version", None)
            if ocr_projection is not None
            else self._client.handshake().runtime_version
        )
        if not isinstance(runtime_version, str) or not runtime_version:
            raise CaptureRuntimeProtocolError("Capture Runtime result has no runtime version.")
        # Pull-session submission has already caused the runtime to validate,
        # reconstruct, and complete the base document.  A Cert Prep review may
        # then change only targetText for local persistence; never bypass the
        # runtime's raw/provenance boundary when accepting that overlay.
        if candidate is not None:
            _assert_review_overlay(candidate, result.result)
        return CaptureRunResult(
            capture_id=capture_id,
            last_event_sequence=result.operation.last_event_sequence,
            raw=result.raw,
            document=candidate if candidate is not None else result.result,
            runtime_version=runtime_version,
            ocr_projection=ocr_projection,
        )

    def confirm_capture(
        self,
        *,
        operation_id: str,
        capture_id: str,
        target_language: str | None,
        review: CaptureReview | None,
        should_cancel: Callable[[], bool],
    ) -> CaptureRunResult:
        try:
            candidate = self.structure_capture(
                operation_id=operation_id,
                capture_id=capture_id,
                target_language=target_language,
                review=review,
                should_cancel=should_cancel,
            )
        except (CaptureRuntimeCanceledError, CaptureRuntimeTimeoutError):
            raise
        except Exception as error:
            reported = self._report_structuring_failure(capture_id, operation_id=operation_id)
            if reported.status is CaptureStatus.FAILED:
                raise CaptureRuntimeJobError(reported, message=str(error)) from error
            raise
        return self.commit_capture(
            operation_id=operation_id,
            capture_id=capture_id,
            candidate=candidate,
            should_cancel=should_cancel,
        )

    def delete(self, capture_id: str) -> None:
        """Delete an ephemeral operation after durable host persistence."""

        self._client.delete_capture(capture_id)

    def get_capture(self, capture_id: str) -> CaptureOperation:
        return self._client.get_capture(capture_id)

    def capture_events(
        self,
        capture_id: str,
        *,
        last_event_id: str | int | None = None,
    ) -> Iterator[CaptureEvent]:
        return self._client.capture_events(capture_id, last_event_id=last_event_id)

    def get_partial(self, capture_id: str) -> PartialCapture:
        return self._client.get_partial(capture_id)

    def get_raw(self, capture_id: str) -> RawCapture:
        return self._client.get_raw(capture_id)

    def get_result(self, capture_id: str) -> CaptureResult:
        return self._client.get_result(capture_id)

    def cancel(self, capture_id: str) -> CaptureOperation:
        return self._cancel_and_confirm(capture_id)

    def report_structuring_failure(
        self,
        capture_id: str,
        *,
        operation_id: str,
        code: str = "host_provider_failed",
        message: str = "Cert Prep's configured structuring provider failed.",
    ) -> CaptureOperation:
        return self._report_structuring_failure(
            capture_id,
            operation_id=operation_id,
            code=code,
            message=message,
        )

    def _assert_source_requirement_ready(self, source_kind: CaptureSourceKind) -> None:
        policy = _SOURCE_REQUIREMENTS.get(source_kind)
        if policy is None:
            return
        requirement_id, display_name = policy
        requirement = self._runtime_requirement(requirement_id)
        if requirement is not None and requirement.status is RuntimeRequirementStatus.READY:
            return
        raise CaptureRuntimeRequirementUnavailableError(
            source_kind=source_kind,
            requirement_id=requirement_id,
            display_name=display_name,
            status=requirement.status if requirement is not None else None,
            detail=requirement.detail if requirement is not None else None,
            install_kind=requirement.install_kind if requirement is not None else None,
        )

    def _refresh_missing_ocr_preflight(
        self,
        source_kind: CaptureSourceKind,
        ready: object,
    ) -> object:
        """Read discovery once more when a PDF or image has no OCR preflight.

        The client keeps the first handshake until an installation reaches a
        terminal status. An engine that finishes while that list is polled used
        to leave the next capture with a stale, empty preflight.
        """

        if source_kind not in {CaptureSourceKind.PDF, CaptureSourceKind.IMAGE}:
            return ready
        if getattr(ready, "ocr_compute", None) is not None:
            return ready
        invalidate_discovery_cache = getattr(self._client, "invalidate_discovery_cache", None)
        if callable(invalidate_discovery_cache):
            invalidate_discovery_cache()
        return self._client.handshake()

    def _assert_ocr_compute_preflight(
        self,
        source_kind: CaptureSourceKind,
        ready: object,
    ) -> None:
        """Require the runtime-owned OCR decision before PDF/image upload.

        Capture Runtime owns adapter discovery and fallback policy. Cert Prep
        only admits the generated decision and presents its user notice; it
        never probes hardware or changes a selected GPU-DML decision.
        """

        if source_kind not in {CaptureSourceKind.PDF, CaptureSourceKind.IMAGE}:
            return
        preflight = getattr(ready, "ocr_compute", None)
        if preflight is None:
            raise CaptureRuntimeCompatibilityError(
                "Capture Runtime did not return the required OCR compute preflight."
            )
        mode = _status_value(getattr(preflight, "mode", None))
        reason = _status_value(getattr(preflight, "reason_code", None))
        notice_required = getattr(preflight, "user_notice_required", None)
        notice_code = _status_value(getattr(preflight, "notice_code", None))
        if mode == "gpu":
            if reason is not None or notice_required is not False or notice_code is not None:
                raise CaptureRuntimeCompatibilityError(
                    "Capture Runtime returned an invalid GPU-DML OCR compute preflight."
                )
            return
        if mode == "cpu-fallback":
            if (
                reason not in {"no_compatible_gpu", "gpu_provider_unavailable"}
                or notice_required is not True
                or notice_code != "ocr_cpu_fallback"
            ):
                raise CaptureRuntimeCompatibilityError(
                    "Capture Runtime returned an invalid CPU-fallback OCR compute preflight."
                )
            return
        raise CaptureRuntimeCompatibilityError(
            "Capture Runtime returned an unsupported OCR compute mode."
        )

    def _runtime_requirement(
        self,
        requirement_id: CaptureRequirementId,
    ) -> RuntimeRequirement | None:
        matches = [
            item
            for item in self._client.get_requirements().items
            if item.requirement_id == requirement_id
        ]
        return matches[0] if len(matches) == 1 else None

    def _wait_for_extraction(
        self,
        operation: CaptureOperation,
        *,
        deadline: float,
        should_cancel: Callable[[], bool],
    ) -> CaptureOperation:
        operation = self._wait_for_status(
            operation,
            stop_statuses={
                CaptureStatus.AWAITING_STRUCTURING,
                *_TERMINAL_STATUSES,
            },
            deadline=deadline,
            should_cancel=should_cancel,
        )
        self._raise_for_terminal(operation)
        return operation

    def _wait_for_status(
        self,
        operation: CaptureOperation,
        *,
        stop_statuses: set[CaptureStatus],
        deadline: float,
        should_cancel: Callable[[], bool],
    ) -> CaptureOperation:
        if operation.status in stop_statuses:
            self._raise_for_terminal(operation)
            return operation
        self._checkpoint(
            operation.capture_id,
            deadline=deadline,
            should_cancel=should_cancel,
        )
        last_sequence = operation.last_event_sequence
        stream_error: Exception | None = None
        terminal_event_seen = False
        try:
            for event in self._client.capture_events(
                operation.capture_id,
                last_event_id=last_sequence,
                on_activity=lambda: self._checkpoint(
                    operation.capture_id,
                    deadline=deadline,
                    should_cancel=should_cancel,
                ),
            ):
                last_sequence = event.sequence
                terminal_event_seen = event.event_type in _TERMINAL_EVENTS
                if (
                    event.event_type is CaptureEventType.RESYNC_REQUIRED
                    or event.event_type in _TERMINAL_EVENTS
                    or event.stage == CaptureStatus.AWAITING_STRUCTURING.value
                ):
                    break
        except (httpx.TransportError, CaptureTransportError) as error:
            # The SDK owns transport reconnects.  If it exhausts those
            # attempts, reconcile the durable runtime state once before
            # reporting an unknown application state.
            stream_error = error
        except CaptureRuntimeProtocolError as error:
            # capture-runtime-client 0.4.1 decodes each HTTP chunk as a
            # complete UTF-8 string. A multi-byte character split across
            # chunks can therefore make an otherwise valid SSE stream look
            # malformed. The runtime's snapshot endpoint remains the durable
            # source of truth, so keep this operation alive and poll it until
            # the requested state is confirmed or the normal deadline wins.
            if not isinstance(error.__cause__, UnicodeDecodeError):
                raise
            return self._poll_after_stream_protocol_error(
                operation.capture_id,
                observed_sequence=last_sequence,
                stop_statuses=stop_statuses,
                deadline=deadline,
                should_cancel=should_cancel,
            )
        current = self._snapshot_after_stream(
            operation.capture_id,
            observed_sequence=last_sequence,
        )
        if current.status in stop_statuses:
            return current
        if terminal_event_seen and current.status not in _TERMINAL_STATUSES:
            # Capture Runtime 0.7 publishes the speech session's `completed`
            # before the capture leaves `extracting`; the snapshot catches up
            # once the session worker has exited. Poll until it agrees.
            return self._poll_after_stream_protocol_error(
                operation.capture_id,
                observed_sequence=last_sequence,
                stop_statuses=stop_statuses,
                deadline=deadline,
                should_cancel=should_cancel,
            )
        raise CaptureRuntimeStateUnknownError(
            current.capture_id,
            "Capture Runtime event stream ended before the requested state was confirmed.",
        ) from stream_error

    def _poll_after_stream_protocol_error(
        self,
        capture_id: str,
        *,
        observed_sequence: int,
        stop_statuses: set[CaptureStatus],
        deadline: float,
        should_cancel: Callable[[], bool],
    ) -> CaptureOperation:
        while True:
            current = self._snapshot_after_stream(
                capture_id,
                observed_sequence=observed_sequence,
            )
            if current.status in stop_statuses:
                return current
            self._checkpoint(
                capture_id,
                deadline=deadline,
                should_cancel=should_cancel,
            )
            remaining = deadline - self._clock()
            if remaining <= 0:
                self._checkpoint(
                    capture_id,
                    deadline=deadline,
                    should_cancel=should_cancel,
                )
                continue
            self._sleeper(min(self._reconciliation_interval_seconds, remaining))

    def _snapshot_after_stream(
        self,
        capture_id: str,
        *,
        observed_sequence: int,
    ) -> CaptureOperation:
        try:
            snapshot = self._client.get_capture(capture_id)
        except Exception as error:
            raise CaptureRuntimeStateUnknownError(
                capture_id,
                "Capture Runtime event stream ended and its snapshot was unavailable.",
            ) from error
        if snapshot.last_event_sequence < observed_sequence:
            raise CaptureRuntimeProtocolError(
                "Capture Runtime snapshot regressed behind the observed event sequence"
            )
        return snapshot

    def _checkpoint(
        self,
        capture_id: str,
        *,
        deadline: float,
        should_cancel: Callable[[], bool],
    ) -> None:
        if should_cancel():
            self._cancel(capture_id)
            raise CaptureRuntimeCanceledError("Document processing was cancelled.")
        if self._clock() >= deadline:
            self._cancel(capture_id)
            raise CaptureRuntimeTimeoutError("Capture Runtime operation timed out.")

    def _report_structuring_failure(
        self,
        capture_id: str,
        *,
        operation_id: str,
        code: str = "host_provider_failed",
        message: str = "Cert Prep's configured structuring provider failed.",
    ) -> CaptureOperation:
        try:
            operation = self._client.report_structuring_failure(
                capture_id,
                code=code,
                message=message,
                idempotency_key=_idempotency_key(operation_id, "structure-failure"),
            )
        except Exception:
            operation = self._get_capture_for_reconciliation(
                capture_id,
                action="a host-provider failure report was not confirmed",
            )
        if operation is None:
            operation = self._get_capture_for_reconciliation(
                capture_id,
                action="a host-provider failure report returned no operation",
            )
        if self._is_terminal(operation):
            return operation
        if self._is_awaiting_structuring(operation):
            return self._cancel_and_confirm(capture_id)
        raise CaptureRuntimeStateUnknownError(
            capture_id,
            "Capture Runtime host-provider failure did not produce a confirmed terminal state.",
        )

    def _cancel(self, capture_id: str) -> None:
        self._cancel_and_confirm(capture_id)

    def _cancel_and_confirm(self, capture_id: str) -> CaptureOperation:
        cancelled: CaptureOperation | None = None
        cancel_error: Exception | None = None
        try:
            cancelled = self._client.cancel_capture(capture_id)
        except Exception as error:
            cancel_error = error
        try:
            confirmed = self._client.get_capture(capture_id)
        except Exception as error:
            if cancelled is not None and self._is_terminal(cancelled):
                return cancelled
            raise CaptureRuntimeStateUnknownError(
                capture_id,
                "Capture Runtime cancellation response and terminal state could not be confirmed.",
            ) from error
        if self._is_terminal(confirmed):
            return confirmed
        raise CaptureRuntimeStateUnknownError(
            capture_id,
            "Capture Runtime cancellation did not produce a confirmed terminal state.",
        ) from cancel_error

    def _get_capture_for_reconciliation(
        self,
        capture_id: str,
        *,
        action: str,
    ) -> CaptureOperation:
        try:
            return self._client.get_capture(capture_id)
        except Exception as error:
            raise CaptureRuntimeStateUnknownError(
                capture_id,
                f"Capture Runtime {action}; the current operation state could not be confirmed.",
            ) from error

    @staticmethod
    def _is_terminal(operation: CaptureOperation) -> bool:
        return operation.status in _TERMINAL_STATUSES

    @staticmethod
    def _is_awaiting_structuring(operation: CaptureOperation) -> bool:
        return operation.status is CaptureStatus.AWAITING_STRUCTURING

    @staticmethod
    def _raise_for_terminal(operation: CaptureOperation) -> None:
        if operation.status is CaptureStatus.CANCELLED:
            raise CaptureRuntimeCanceledError("Capture Runtime operation was cancelled.")
        if operation.status is CaptureStatus.FAILED:
            raise CaptureRuntimeJobError(operation)


def _capture_document(
    candidate: CaptureDocument | str | bytes | Mapping[str, object],
) -> CaptureDocument:
    try:
        if isinstance(candidate, CaptureDocument):
            return candidate
        if isinstance(candidate, Mapping):
            return CaptureDocument.model_validate(dict(candidate))
        return CaptureDocument.model_validate_json(candidate)
    except (ValidationError, ValueError, json.JSONDecodeError) as error:
        raise CaptureRuntimeProtocolError(
            "Host structuring candidate does not satisfy CaptureDocument"
        ) from error


def _is_ocr_source(media_type: str) -> bool:
    normalized = media_type.strip().lower()
    return normalized == "application/pdf" or normalized.startswith("image/")


def _validate_ocr_projection(
    projection: object,
    *,
    capture_id: str,
    raw: RawCapture,
) -> None:
    """Enforce the runtime page/provenance seam before host persistence.

    The generated SDK validates the wire shape. This small consumer
    guard validates the invariants that matter to Cert Prep: source identity,
    complete page coverage, successful page status, and resolved Paddle
    provenance. It deliberately does not recreate OCR or confidence logic.
    """

    actual_capture_id = getattr(projection, "capture_id", None)
    if actual_capture_id != capture_id:
        raise CaptureRuntimeProtocolError(
            "Capture Runtime OCR projection capture identity does not match."
        )
    projection_status = _status_value(getattr(projection, "status", None))
    if projection_status != "completed":
        raise CaptureRuntimeProtocolError(
            "Capture Runtime OCR projection did not complete successfully."
        )
    source = getattr(projection, "source", None)
    if source is None or getattr(source, "sha256", None) != raw.source.sha256:
        raise CaptureRuntimeProtocolError(
            "Capture Runtime OCR projection source digest does not match."
        )
    page_count = getattr(projection, "processed_page_count", None)
    pages = getattr(projection, "pages", None)
    if not isinstance(page_count, int) or page_count < 1 or not isinstance(pages, list):
        raise CaptureRuntimeProtocolError(
            "Capture Runtime OCR projection page envelope is invalid."
        )
    if len(pages) != page_count or [getattr(page, "page", None) for page in pages] != list(
        range(1, page_count + 1)
    ):
        raise CaptureRuntimeProtocolError(
            "Capture Runtime OCR projection pages must cover 1..N exactly once."
        )

    provenance = getattr(projection, "provenance", None)
    if not _resolved_ocr_provenance(provenance):
        raise CaptureRuntimeProtocolError(
            "Capture Runtime OCR projection provenance is not resolved PaddleOCR."
        )
    for page in pages:
        status = _status_value(getattr(page, "status", None))
        text = getattr(page, "text", "")
        if status == "failed":
            raise CaptureRuntimeProtocolError(
                "Capture Runtime OCR projection contains a failed page."
            )
        if status == "recognized" and not isinstance(text, str):
            raise CaptureRuntimeProtocolError(
                "Capture Runtime OCR recognized page text is invalid."
            )
        if status == "recognized" and not text.strip():
            raise CaptureRuntimeProtocolError(
                "Capture Runtime OCR recognized page has no text."
            )
        if status == "empty" and text.strip():
            raise CaptureRuntimeProtocolError(
                "Capture Runtime OCR empty page contains text."
            )
        if not _resolved_ocr_provenance(getattr(page, "provenance", None)):
            raise CaptureRuntimeProtocolError(
                "Capture Runtime OCR page provenance is not resolved PaddleOCR."
            )


def _resolved_ocr_provenance(provenance: object) -> bool:
    status = _status_value(getattr(provenance, "status", None))
    return (
        status == "resolved"
        and getattr(provenance, "engine", None) == "text-recognition"
        and bool(str(getattr(provenance, "model", "")).strip())
        and bool(str(getattr(provenance, "model_digest", "")).strip())
        and bool(str(getattr(provenance, "device", "")).strip())
        and bool(str(getattr(provenance, "profile_id", "")).strip())
        and bool(str(getattr(provenance, "profile_spec_sha256", "")).strip())
    )


def _status_value(value: object) -> str | None:
    """Read enum-backed test fakes and string-backed SDK statuses."""

    candidate = getattr(value, "value", value)
    return candidate if isinstance(candidate, str) else None


def _acceptance_pdf_page_numbers(
    source_kind: CaptureSourceKind,
) -> tuple[int, ...] | None:
    """Translate the PDF-only acceptance switch into a bounded scope."""

    scope = os.environ.get("CAPTURE_ACCEPTANCE_PDF_PAGE_SCOPE", "").strip()
    if not scope or source_kind is not CaptureSourceKind.PDF:
        return None
    if scope != "page-1":
        raise CaptureRuntimeCompatibilityError(
            "CAPTURE_ACCEPTANCE_PDF_PAGE_SCOPE only supports page-1."
        )
    return (1,)


def _assert_review_overlay(candidate: CaptureDocument, runtime_document: CaptureDocument) -> None:
    """Allow only host review text changes after a completed pull session."""

    candidate_payload = candidate.model_dump(mode="json", by_alias=True)
    runtime_payload = runtime_document.model_dump(mode="json", by_alias=True)
    candidate_blocks = candidate_payload.get("blocks")
    runtime_blocks = runtime_payload.get("blocks")
    if not isinstance(candidate_blocks, list) or not isinstance(runtime_blocks, list):
        raise CaptureRuntimeProtocolError("Capture Runtime result has an invalid block projection")
    if len(candidate_blocks) != len(runtime_blocks):
        raise CaptureRuntimeProtocolError("Capture review changed the runtime block count")
    for candidate_block, runtime_block in zip(candidate_blocks, runtime_blocks, strict=True):
        if not isinstance(candidate_block, dict) or not isinstance(runtime_block, dict):
            raise CaptureRuntimeProtocolError("Capture review changed the runtime block shape")
        candidate_without_text = {
            key: value for key, value in candidate_block.items() if key != "targetText"
        }
        runtime_without_text = {
            key: value for key, value in runtime_block.items() if key != "targetText"
        }
        if candidate_without_text != runtime_without_text:
            raise CaptureRuntimeProtocolError(
                "Capture review changed runtime provenance or semantic block identity"
            )
    candidate_payload.pop("blocks", None)
    runtime_payload.pop("blocks", None)
    # The document-level targetText is a derived projection of block text and
    # may change with a host review overlay just like each block targetText.
    candidate_payload.pop("targetText", None)
    runtime_payload.pop("targetText", None)
    if candidate_payload != runtime_payload:
        raise CaptureRuntimeProtocolError(
            "Capture review changed runtime source or document provenance"
        )


def _idempotency_key(operation_id: str, stage: str) -> UUID:
    return uuid5(_IDEMPOTENCY_NAMESPACE, f"{operation_id}:{stage}")


__all__ = [
    "CaptureRunResult",
    "CaptureRuntimeCanceledError",
    "CaptureRuntimeJobError",
    "CaptureRuntimeRequirementUnavailableError",
    "CaptureRuntimeStateUnknownError",
    "CaptureRuntimeTimeoutError",
    "CertPrepCaptureCoordinator",
]
