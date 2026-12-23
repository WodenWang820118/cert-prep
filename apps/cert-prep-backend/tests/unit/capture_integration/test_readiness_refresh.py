"""An outdated readiness is read again before a PDF or image capture is rejected."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from threading import Event
from types import SimpleNamespace

import httpx
import pytest
from conftest import _test_runtime_requirements

from capture_runtime_client import (
    CAPTURE_RUNTIME_VERSION,
    CaptureSourceKind,
    RuntimeInstallation,
    RuntimeInstallationStatus,
)
from cert_prep_backend.capture_integration.infrastructure.client import (
    CaptureRuntimeClient,
    CaptureRuntimeCompatibilityError,
    CaptureRuntimeError,
)
from cert_prep_backend.capture_integration.infrastructure.coordinator import (
    CaptureRuntimeRequirementUnavailableError,
    CertPrepCaptureCoordinator,
)
from cert_prep_backend.capture_integration.infrastructure.host_models import RuntimeReady


_TOKEN = "capture-sidecar-process-token-that-stays-in-backend"
_NOW = datetime(2026, 8, 13, 4, 0, tzinfo=UTC)


def _ready(*, gpu: bool) -> RuntimeReady:
    payload: dict[str, object] = {
        "ready": True,
        "service": "capture-runtime",
        "apiVersion": "2.0",
        "runtimeVersion": CAPTURE_RUNTIME_VERSION,
        "captureDocumentSchemaVersion": "2",
        "capabilities": {
            "structuringModes": ["host", "runtime"],
            "supportsCancellation": True,
            "supportsRawDiagnostics": True,
            "maxUploadBytes": 50_000_000,
            "maxChunkBytes": 1_048_576,
            "checkpointIntervalMs": 250,
            "heartbeatIntervalMs": 1000,
            "stallTimeoutMs": 30_000,
            "supportsProgressiveRecording": True,
            "captureKinds": ["pdf", "image", "recording"],
        },
    }
    if gpu:
        payload["ocrCompute"] = {
            "apiVersion": "2.0",
            "schemaVersion": "1",
            "service": "capture-runtime",
            "runtimeVersion": CAPTURE_RUNTIME_VERSION,
            "contractSetVersion": "2",
            "contractSetSha256": "a" * 64,
            "mode": "gpu",
            "adapterClass": "dedicated",
            "reasonCode": None,
            "userNoticeRequired": False,
            "noticeCode": None,
        }
    return RuntimeReady.model_validate(payload)


def _installation(status: RuntimeInstallationStatus) -> RuntimeInstallation:
    return RuntimeInstallation(
        installation_id="installation-1",
        requirement_id="text-recognition",
        status=status,
        progress=1,
        created_at=_NOW,
        updated_at=_NOW,
    )


def _client_with_installations(monkeypatch: pytest.MonkeyPatch, installations: list[object]):
    import cert_prep_backend.capture_integration.infrastructure.client as client_module

    class FakeSdk:
        def __init__(self, **_kwargs: object) -> None:
            self.readiness_reads = 0

        def discover(self) -> SimpleNamespace:
            return SimpleNamespace(ready=_ready(gpu=False))

        def handshake(self) -> RuntimeReady:
            self.readiness_reads += 1
            return _ready(gpu=True)

        def list_installations(self) -> list[object]:
            return installations

    monkeypatch.setattr(client_module, "SdkCaptureRuntimeClient", FakeSdk)
    return client_module.CaptureRuntimeClient(
        base_url="http://127.0.0.1:43123",
        bearer_token=_TOKEN,
    )


@pytest.mark.parametrize(
    "status",
    [
        RuntimeInstallationStatus.COMPLETED,
        RuntimeInstallationStatus.FAILED,
        RuntimeInstallationStatus.CANCELLED,
        RuntimeInstallationStatus.MANUAL_ACTION_REQUIRED,
    ],
)
def test_after_a_terminal_installation_the_readiness_is_read_again_once(
    monkeypatch: pytest.MonkeyPatch,
    status: RuntimeInstallationStatus,
) -> None:
    client = _client_with_installations(monkeypatch, [_installation(status)])

    assert client.handshake().ocr_compute is None
    listed = client.list_installations()
    refreshed = client.handshake()

    assert listed.items[0].status == status
    assert refreshed.ocr_compute is not None
    assert refreshed.ocr_compute.mode == "gpu"
    assert client.handshake() is refreshed
    assert client._sdk.readiness_reads == 1


def test_a_running_installation_does_not_read_the_readiness_again(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = _client_with_installations(
        monkeypatch,
        [_installation(RuntimeInstallationStatus.RUNNING)],
    )

    assert client.handshake().ocr_compute is None
    client.list_installations()
    assert client.handshake().ocr_compute is None
    assert client._sdk.readiness_reads == 0


class _PreflightCleared(Exception):
    """Sentinel raised once the OCR preflight has been admitted."""


class _RequirementsUnreadable(Exception):
    """Stands in for a transport or decode failure of the requirements read."""


class _RefreshingClient:
    def __init__(
        self,
        readies: list[object],
        *,
        requirement_status: str | None = None,
    ) -> None:
        self._readies = list(readies)
        self._requirement_status = requirement_status
        self.handshakes = 0
        self.forgotten = 0
        self.requirement_reads = 0

    def handshake(self) -> object:
        self.handshakes += 1
        if not self._readies:
            raise AssertionError("handshake was called with no readiness left")
        if len(self._readies) == 1:
            return self._readies[0]
        return self._readies.pop(0)

    def forget_readiness(self) -> None:
        self.forgotten += 1

    def get_requirements(self) -> object:
        self.requirement_reads += 1
        if self._requirement_status is None:
            raise _PreflightCleared
        if self._requirement_status == "unreadable":
            raise _RequirementsUnreadable("requirements request failed")
        return _test_runtime_requirements(self._requirement_status)


def _begin(client: _RefreshingClient, kind: CaptureSourceKind) -> None:
    coordinator = CertPrepCaptureCoordinator(client=client, structurer=SimpleNamespace())
    coordinator.begin_capture(
        operation_id="capture-1",
        file_name="sample.pdf" if kind is not CaptureSourceKind.RECORDING else "sample.wav",
        content=b"source bytes",
        media_type="application/pdf" if kind is not CaptureSourceKind.RECORDING else "audio/wav",
        source_kind=kind,
        target_language=None,
        should_cancel=lambda: False,
    )


@pytest.mark.parametrize("kind", [CaptureSourceKind.PDF, CaptureSourceKind.IMAGE])
def test_a_missing_ocr_preflight_is_read_again_before_it_is_rejected(
    kind: CaptureSourceKind,
) -> None:
    client = _RefreshingClient(
        [_ready(gpu=False), _ready(gpu=False)], requirement_status="ready"
    )

    with pytest.raises(
        CaptureRuntimeCompatibilityError,
        match="Capture Runtime did not return the required OCR compute preflight\\.$",
    ):
        _begin(client, kind)

    assert client.handshakes == 2
    assert client.forgotten == 1
    assert client.requirement_reads == 1


@pytest.mark.parametrize("kind", [CaptureSourceKind.PDF, CaptureSourceKind.IMAGE])
def test_a_missing_ocr_preflight_names_an_ocr_requirement_that_is_not_ready(
    kind: CaptureSourceKind,
) -> None:
    client = _RefreshingClient(
        [_ready(gpu=False), _ready(gpu=False)], requirement_status="unavailable"
    )

    with pytest.raises(
        CaptureRuntimeRequirementUnavailableError,
        match=" is unavailable\\. ",
    ) as raised:
        _begin(client, kind)

    assert raised.value.requirement_id == "text-recognition"
    assert raised.value.source_kind is kind
    assert client.requirement_reads == 1


@pytest.mark.parametrize("kind", [CaptureSourceKind.PDF, CaptureSourceKind.IMAGE])
def test_a_missing_ocr_preflight_stays_a_compatibility_error_when_requirements_cannot_be_read(
    kind: CaptureSourceKind,
) -> None:
    client = _RefreshingClient(
        [_ready(gpu=False), _ready(gpu=False)], requirement_status="unreadable"
    )

    with pytest.raises(
        CaptureRuntimeCompatibilityError,
        match="Capture Runtime did not return the required OCR compute preflight\\.$",
    ) as raised:
        _begin(client, kind)

    assert isinstance(raised.value.__cause__, _RequirementsUnreadable)
    assert client.requirement_reads == 1


@pytest.mark.parametrize("kind", [CaptureSourceKind.PDF, CaptureSourceKind.IMAGE])
def test_a_refreshed_ocr_preflight_is_accepted(kind: CaptureSourceKind) -> None:
    client = _RefreshingClient([_ready(gpu=False), _ready(gpu=True)])

    with pytest.raises(_PreflightCleared):
        _begin(client, kind)

    assert client.handshakes == 2
    assert client.forgotten == 1
    assert client.requirement_reads == 1


@pytest.mark.parametrize("kind", [CaptureSourceKind.PDF, CaptureSourceKind.IMAGE])
def test_an_invalid_ocr_preflight_is_rejected_without_another_handshake(
    kind: CaptureSourceKind,
) -> None:
    invalid = _ready(gpu=True).model_copy(
        update={
            "ocr_compute": SimpleNamespace(
                mode="gpu",
                adapter_class="dedicated",
                reason_code="no_compatible_gpu",
                user_notice_required=True,
                notice_code="ocr_cpu_fallback",
            )
        }
    )
    client = _RefreshingClient([invalid, _ready(gpu=True)], requirement_status="ready")

    with pytest.raises(CaptureRuntimeCompatibilityError, match="invalid GPU-DML"):
        _begin(client, kind)

    assert client.handshakes == 1
    assert client.forgotten == 0
    assert client.requirement_reads == 1


def test_audio_capture_does_not_refresh_a_missing_ocr_preflight() -> None:
    client = _RefreshingClient([_ready(gpu=False), _ready(gpu=True)])

    with pytest.raises(_PreflightCleared):
        _begin(client, CaptureSourceKind.RECORDING)

    assert client.handshakes == 1
    assert client.forgotten == 0
    assert client.requirement_reads == 1


def test_a_readiness_check_waits_for_the_discovery_of_another_call() -> None:
    """After a restart the page asks for readiness and requirements at the same time (#200)."""

    discovering = Event()
    release = Event()

    def runtime(_request: httpx.Request) -> httpx.Response:
        discovering.set()
        assert release.wait(5)
        return httpx.Response(503, json={"code": "starting", "message": "starting"})

    client = CaptureRuntimeClient(
        base_url="http://127.0.0.1:43123",
        bearer_token=_TOKEN,
        client=httpx.Client(
            base_url="http://127.0.0.1:43123", transport=httpx.MockTransport(runtime)
        ),
    )
    with ThreadPoolExecutor(max_workers=2) as executor:
        requirements = executor.submit(client.get_requirements)
        assert discovering.wait(5)
        readiness = executor.submit(client.handshake)
        # Unfixed, the readiness check fails here, before the runtime has answered.
        try:
            with pytest.raises(TimeoutError):
                readiness.exception(timeout=0.2)
        finally:
            release.set()
        for call in (requirements, readiness):
            error = call.exception(timeout=5)
            assert isinstance(error, CaptureRuntimeError)
            assert "re-entered" not in str(error)
