"""Cert Prep's authenticated adapter for Capture Runtime pull sessions.

The runtime owns batching, semantic validation and provenance reconstruction. Cert Prep has
nothing to add to what was recognized: its engine hands each segment back as one block, without
a language model.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
import hashlib
from time import monotonic
from uuid import UUID, uuid5

from capture_runtime_client import (
    CaptureDocument,
    CaptureEngine,
    OpenStructuringSession,
    RawCapture,
    StructuringBatch,
    StructuringProviderCapability,
    StructuringSemanticBlock,
    StructuringSessionStatus,
    SubmitStructuringBatch,
)

from cert_prep_backend.capture_integration.infrastructure.client import CaptureRuntimeClient


_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema"
_PLANNING_PROFILE = "qwen3.5-4b-structure-v1"
_IDEMPOTENCY_NAMESPACE = UUID("b76c9346-c90d-4705-889f-c7a0ae4bf0f2")
_IDENTITY_STRUCTURING_ENGINE = CaptureEngine(
    engine="cert-prep-host",
    model="capture-document-pass-through-v1",
    digest=f"sha256:{hashlib.sha256(b'capture-document-pass-through-v1').hexdigest()}",
)


class CaptureStructuringCanceledError(RuntimeError):
    """Host structuring observed cancellation at a batch boundary."""


class CaptureStructuringTimeoutError(TimeoutError):
    """Host structuring observed its deadline at a batch boundary."""


class CertPrepCaptureStructuringAdapter:
    """Passes the recognized segments through an authenticated typed pull session."""

    def __init__(self, runtime_client: CaptureRuntimeClient) -> None:
        self._runtime_client = runtime_client

    def structure(
        self,
        raw: RawCapture,
        *,
        capture_id: str,
        operation_id: str,
        should_cancel: Callable[[], bool] = lambda: False,
        deadline: float | None = None,
        monotonic_clock: Callable[[], float] = monotonic,
    ) -> CaptureDocument:
        """Submit every runtime-planned batch; the runtime builds the document from them."""

        self._checkpoint(should_cancel, deadline, monotonic_clock)
        engine = _IDENTITY_STRUCTURING_ENGINE
        session = self._runtime_client.open_structuring_session(
            capture_id,
            OpenStructuringSession(
                profile_id=_PLANNING_PROFILE,
                target_language=None,
                provider_capability=StructuringProviderCapability(
                    provider=engine,
                    schema_dialect=_SCHEMA_DIALECT,
                ),
                schema_dialect=_SCHEMA_DIALECT,
            ),
            idempotency_key=operation_id,
        )
        if session.capture_id != capture_id:
            raise ValueError("Capture Runtime structuring session identity does not match capture")

        engine_payload = engine.model_dump(mode="json", by_alias=True)
        if (
            session.provider_capability.provider.model_dump(mode="json", by_alias=True)
            != engine_payload
        ):
            raise ValueError("Capture Runtime opened a different provider identity")
        segments_by_id = {segment.segment_id: segment for segment in raw.segments}
        next_batch = session.next_batch_index
        while next_batch < session.batch_count:
            self._checkpoint(should_cancel, deadline, monotonic_clock)
            batch = self._runtime_client.get_structuring_batch(capture_id, next_batch)
            if batch.capture_id != capture_id or batch.batch_index != next_batch:
                raise ValueError("Capture Runtime returned a mismatched structuring batch")
            session = self._runtime_client.submit_structuring_batch(
                capture_id,
                next_batch,
                _pass_through(batch, segments_by_id),
                idempotency_key=_batch_idempotency_key(operation_id, next_batch),
            )
            next_batch = session.next_batch_index
            if session.status in {
                StructuringSessionStatus.FAILED,
                StructuringSessionStatus.CANCELLED,
            }:
                raise ValueError("Capture Runtime structuring session did not complete")

        result = self._runtime_client.get_result(capture_id)
        if result.operation.status.value != "completed":
            raise ValueError("Capture Runtime did not attach a completed structuring result")
        result_engine = result.result.structuring_engine
        if (
            result_engine is None
            or result_engine.model_dump(mode="json", by_alias=True) != engine_payload
        ):
            raise ValueError("Capture Runtime changed the session provider identity")
        return result.result

    @staticmethod
    def _checkpoint(
        should_cancel: Callable[[], bool],
        deadline: float | None,
        monotonic_clock: Callable[[], float],
    ) -> None:
        if should_cancel():
            raise CaptureStructuringCanceledError("Capture structuring was cancelled.")
        if deadline is not None and monotonic_clock() >= deadline:
            raise CaptureStructuringTimeoutError("Capture structuring exceeded its deadline.")


def _pass_through(
    batch: StructuringBatch, segments_by_id: Mapping[str, object]
) -> SubmitStructuringBatch:
    blocks: list[StructuringSemanticBlock] = []
    for segment_id in batch.source_segment_ids:
        if segment_id not in segments_by_id:
            raise ValueError("Capture Runtime planned a batch with an unknown segment")
        locator = getattr(segments_by_id[segment_id], "locator", None)
        is_spoken = getattr(locator, "kind", None) == "time"
        blocks.append(
            StructuringSemanticBlock.model_validate(
                {
                    "sourceSegmentId": segment_id,
                    "type": "transcript" if is_spoken else "paragraph",
                },
                strict=True,
            )
        )
    return SubmitStructuringBatch(batch_digest=batch.batch_digest, blocks=blocks)


def _batch_idempotency_key(operation_id: str, batch_index: int) -> str:
    return str(uuid5(_IDEMPOTENCY_NAMESPACE, f"{operation_id}:structuring-batch:{batch_index}"))


__all__ = [
    "CaptureStructuringCanceledError",
    "CaptureStructuringTimeoutError",
    "CertPrepCaptureStructuringAdapter",
]
