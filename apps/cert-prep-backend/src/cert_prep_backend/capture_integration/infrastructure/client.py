"""Thin Cert Prep adapter over the published Capture Runtime v2 SDK.

The SDK owns discovery, hash negotiation, transport, retries, SSE parsing, and
wire decoding.  This module retains only Cert Prep's product-facing upload
shape and small collection wrappers used by the backend domain.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass
from threading import Lock
from typing import BinaryIO
from uuid import UUID

import httpx

from capture_runtime_client import (
    CaptureEvent,
    CaptureOperation,
    CaptureRuntimeClient as SdkCaptureRuntimeClient,
    CaptureRuntimeCompatibilityError,
    CaptureRuntimeError,
    CaptureRuntimeProtocolError,
    CaptureSourceKind,
    CaptureResult,
    CaptureUpload as SdkCaptureUpload,
    HttpRuntimeTransport,
    PartialCapture,
    OpenStructuringSession,
    RawCapture,
    RuntimeInstallation,
    RuntimeInstallations,
    RuntimeRequirements,
    StructuringBatch,
    StructuringSession,
    StructuringMode,
    SubmitStructuringBatch,
)
from cert_prep_backend.capture_integration.infrastructure.host_models import RuntimeReady


_TERMINAL_INSTALLATION_STATUSES = frozenset(
    {"completed", "failed", "cancelled", "manual_action_required"}
)


@dataclass(frozen=True, slots=True)
class CaptureUpload:
    """Cert Prep upload input; durable file ownership stays with the host."""

    file_name: str
    content: bytes | BinaryIO
    media_type: str = "application/octet-stream"
    pdf_page_numbers: tuple[int, ...] | None = None
    # Audio only: the language spoken in the recording; None keeps Capture's Chinese default.
    spoken_language: str | None = None


class CaptureRuntimeClient:
    """Backend-only product adapter; all protocol behavior belongs to the SDK."""

    def __init__(
        self,
        *,
        base_url: str,
        bearer_token: str,
        timeout_seconds: float = 30,
        client: httpx.Client | None = None,
    ) -> None:
        transport = HttpRuntimeTransport(
            base_url=base_url,
            bearer_token=bearer_token,
            timeout_seconds=timeout_seconds,
            client=client,
        )
        self._sdk = SdkCaptureRuntimeClient(
            transport=transport,
            timeout_seconds=timeout_seconds,
        )
        # The SDK's discovery guard is instance-scoped: it rejects a second
        # thread as a re-entry. Every SDK call discovers implicitly, so all of
        # them, not only the handshake, first discover under this lock.
        self._discovery_lock = Lock()
        self._refreshed_ready: RuntimeReady | None = None
        self._ready_outdated = False

    def __repr__(self) -> str:
        return f"{type(self).__name__}(sdk={type(self._sdk).__name__})"

    def close(self) -> None:
        self._sdk.close()

    def __enter__(self) -> CaptureRuntimeClient:
        return self

    def __exit__(self, *_args: object) -> None:
        self.close()

    def handshake(self) -> RuntimeReady:
        """Negotiate the exact allowlisted contract before returning readiness."""

        with self._discovery_lock:
            discovered = self._sdk.discover().ready
            if self._ready_outdated:
                # Only the readiness is read again. The discovery itself stays:
                # without it, a call in progress would start one of its own.
                self._refreshed_ready = self._sdk.handshake()
                self._ready_outdated = False
            return self._refreshed_ready or discovered

    def _discovered_sdk(self) -> SdkCaptureRuntimeClient:
        """Return the SDK with a cached discovery, so its next call does not start one."""

        with self._discovery_lock:
            self._sdk.discover()
        return self._sdk

    def get_requirements(self) -> RuntimeRequirements:
        return self._discovered_sdk().get_requirements()

    def start_installation(
        self,
        requirement_id: str,
        *,
        idempotency_key: UUID | str,
    ) -> RuntimeInstallation:
        return self._discovered_sdk().start_installation(
            requirement_id,
            idempotency_key=idempotency_key,
        )

    def forget_readiness(self) -> None:
        """Make the next handshake read the readiness from the runtime again."""

        with self._discovery_lock:
            self._ready_outdated = True

    def list_installations(self) -> RuntimeInstallations:
        installations = RuntimeInstallations(items=self._discovered_sdk().list_installations())
        if any(
            _installation_status_value(installation) in _TERMINAL_INSTALLATION_STATUSES
            for installation in installations.items
        ):
            self.forget_readiness()
        return installations

    def get_installation(self, installation_id: str) -> RuntimeInstallation:
        installation = self._discovered_sdk().get_installation(installation_id)
        if _installation_status_value(installation) in _TERMINAL_INSTALLATION_STATUSES:
            # A cold runtime reports no OCR compute before text-recognition is
            # installed, so the readiness check after the installation must not
            # answer from the readiness read before it.
            self.forget_readiness()
        return installation

    def cancel_installation(self, installation_id: str) -> RuntimeInstallation:
        return self._discovered_sdk().cancel_installation(installation_id)

    def start_capture(
        self,
        upload: CaptureUpload,
        *,
        source_kind: CaptureSourceKind | str,
        client_request_id: str,
        target_language: str | None = None,
    ) -> CaptureOperation:
        content = _upload_bytes(upload.content)
        if not content:
            raise ValueError("Capture upload must not be empty")
        file_name = upload.file_name.strip()
        if not file_name or len(file_name) > 255:
            raise ValueError("Capture upload filename must contain 1 to 255 characters")
        media_type = upload.media_type.strip()
        if not media_type:
            raise ValueError("Capture upload media type must not be empty")
        kind = CaptureSourceKind(source_kind)
        if upload.pdf_page_numbers is not None:
            _assert_pdf_page_scope(kind, upload.pdf_page_numbers)
        sdk_upload = SdkCaptureUpload(
            file_name=file_name,
            content=content,
            source_kind=kind,
            media_type=media_type,
            structuring_mode=StructuringMode.HOST,
            target_language=target_language,
            spoken_language=upload.spoken_language,
            pdf_page_numbers=upload.pdf_page_numbers,
        )
        return self._discovered_sdk().start_capture(
            sdk_upload,
            client_request_id=client_request_id,
        )

    def get_capture(self, capture_id: str) -> CaptureOperation:
        return self._discovered_sdk().get_capture(capture_id)

    def capture_events(
        self,
        capture_id: str,
        *,
        last_event_id: str | int | None = None,
        max_reconnects: int | None = None,
        on_activity: Callable[[], None] | None = None,
    ) -> Iterator[CaptureEvent]:
        return self._discovered_sdk().capture_events(
            capture_id,
            last_event_id=last_event_id,
            max_reconnects=2 if max_reconnects is None else max_reconnects,
            on_activity=on_activity,
        )

    def get_partial(self, capture_id: str) -> PartialCapture:
        return self._discovered_sdk().get_partial(capture_id)

    def get_raw(self, capture_id: str) -> RawCapture:
        return self._discovered_sdk().get_raw(capture_id)

    def get_ocr(self, capture_id: str) -> object:
        """Return the runtime-owned OCR page projection."""

        return self._discovered_sdk().get_ocr(capture_id)

    def get_result(self, capture_id: str) -> CaptureResult:
        return self._discovered_sdk().get_result(capture_id)

    def open_structuring_session(
        self,
        capture_id: str,
        request: OpenStructuringSession | Mapping[str, object],
        *,
        idempotency_key: UUID | str,
    ) -> StructuringSession:
        """Open or replay an authenticated typed pull-structuring session."""

        return self._discovered_sdk().open_structuring_session(
            capture_id,
            request,
            idempotency_key=idempotency_key,
        )

    def get_structuring_session(self, capture_id: str) -> StructuringSession:
        return self._discovered_sdk().get_structuring_session(capture_id)

    def get_structuring_batch(self, capture_id: str, batch_index: int) -> StructuringBatch:
        return self._discovered_sdk().get_structuring_batch(capture_id, batch_index)

    def submit_structuring_batch(
        self,
        capture_id: str,
        batch_index: int,
        submission: SubmitStructuringBatch | Mapping[str, object],
        *,
        idempotency_key: UUID | str,
    ) -> StructuringSession:
        return self._discovered_sdk().submit_structuring_batch(
            capture_id,
            batch_index,
            submission,
            idempotency_key=idempotency_key,
        )

    def report_structuring_failure(
        self,
        capture_id: str,
        *,
        code: str,
        message: str,
        idempotency_key: UUID | str,
    ) -> CaptureOperation:
        return self._discovered_sdk().report_structuring_failure(
            capture_id,
            code=code,
            message=message,
            idempotency_key=idempotency_key,
        )

    def cancel_capture(self, capture_id: str) -> CaptureOperation:
        return self._discovered_sdk().cancel_capture(capture_id)

    def delete_capture(self, capture_id: str) -> None:
        self._discovered_sdk().delete_capture(capture_id)


def _upload_bytes(content: bytes | BinaryIO) -> bytes:
    if isinstance(content, bytes):
        return content
    value = content.read()
    if not isinstance(value, bytes):
        raise TypeError("Capture upload stream must return bytes")
    return value


def _assert_pdf_page_scope(
    source_kind: CaptureSourceKind,
    page_numbers: tuple[int, ...],
) -> None:
    if source_kind is not CaptureSourceKind.PDF:
        raise ValueError("PDF page scope is only valid for PDF captures.")
    if (
        not page_numbers
        or len(page_numbers) > 500
        or any(isinstance(page, bool) or not isinstance(page, int) for page in page_numbers)
        or page_numbers != tuple(range(1, len(page_numbers) + 1))
    ):
        raise ValueError("PDF page numbers must be a non-empty ordered prefix from page one.")


__all__ = [
    "CaptureRuntimeClient",
    "CaptureRuntimeCompatibilityError",
    "CaptureRuntimeError",
    "CaptureRuntimeProtocolError",
    "CaptureResult",
    "CaptureUpload",
]


def _installation_status_value(installation: RuntimeInstallation) -> object:
    status = getattr(installation, "status", None)
    return getattr(status, "value", status)
