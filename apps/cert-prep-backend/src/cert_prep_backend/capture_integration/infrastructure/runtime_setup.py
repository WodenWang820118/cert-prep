"""Capture Runtime setup calls the runtime router needs, without SDK types leaving here."""

from __future__ import annotations

from collections.abc import Callable
from http import HTTPStatus
from typing import NoReturn
from uuid import UUID

from cert_prep_backend.capture_integration.application.errors import CaptureRuntimeSetupRejected
from cert_prep_backend.capture_integration.infrastructure.client import (
    CaptureRuntimeClient,
    CaptureRuntimeCompatibilityError,
    CaptureRuntimeError,
    CaptureRuntimeProtocolError,
)

_INCOMPATIBLE_SETUP = "Capture Runtime returned an incompatible setup response."


class ClientCaptureRuntimeSetup:
    """The process Capture Runtime client as the setup port."""

    def __init__(self, client: CaptureRuntimeClient) -> None:
        self._client = client

    def handshake(self) -> object:
        return _call(self._client.handshake)

    def requirements(self) -> object:
        return _call(self._client.get_requirements)

    def start_installation(self, requirement_id: str, *, idempotency_key: UUID) -> object:
        return _call(
            lambda: self._client.start_installation(
                requirement_id,
                idempotency_key=idempotency_key,
            )
        )

    def installations(self) -> object:
        return _call(self._client.list_installations)

    def installation(self, installation_id: str) -> object:
        # get_installation makes the next handshake read the readiness again after a terminal status.
        return _call(lambda: self._client.get_installation(installation_id))

    def cancel_installation(self, installation_id: str) -> object:
        return _call(lambda: self._client.cancel_installation(installation_id))


def _call(operation: Callable[[], object]) -> object:
    try:
        return operation()
    except (
        CaptureRuntimeCompatibilityError,
        CaptureRuntimeError,
        CaptureRuntimeProtocolError,
    ) as error:
        _reject_runtime_error(error)


def _response_status(runtime_status: int) -> int:
    """The SDK reports 0 when the runtime gave no HTTP status; that cannot be sent on."""

    if HTTPStatus.BAD_REQUEST <= runtime_status <= 599:
        return runtime_status
    return HTTPStatus.BAD_GATEWAY


def _reject_runtime_error(
    error: CaptureRuntimeCompatibilityError
    | CaptureRuntimeError
    | CaptureRuntimeProtocolError,
) -> NoReturn:
    # Compatibility and protocol errors subclass CaptureRuntimeError, so this
    # branch is the one that runs for them. The later branches keep the old
    # order for an error that is not a CaptureRuntimeError.
    if isinstance(error, CaptureRuntimeError):
        raise CaptureRuntimeSetupRejected(
            status_code=_response_status(error.status_code),
            code=error.code,
            message=error.runtime_message,
            details=error.details,
        ) from error
    if isinstance(error, CaptureRuntimeCompatibilityError):
        code = "capture_runtime_incompatible"
    else:
        code = "capture_runtime_protocol_error"
    raise CaptureRuntimeSetupRejected(
        status_code=502,
        code=code,
        message=_INCOMPATIBLE_SETUP,
    ) from error
