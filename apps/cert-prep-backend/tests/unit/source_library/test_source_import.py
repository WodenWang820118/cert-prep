"""Importing a source without a capture review: which failures fail its operation, how an
upload id already in use is refused, and how extraction and question_generation finish the run."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, replace

import pytest

from cert_prep_contracts.sources import SourceKind

from cert_prep_backend.platform.config import Settings
from cert_prep_backend.platform.errors import (
    SourceOperationConflictError,
    SourceProcessingCanceledError,
    NotFoundError,
)
from cert_prep_backend.source_library.application import use_cases
from cert_prep_backend.source_library.application.errors import (
    SourceExtractionFailed,
    SourceTooLarge,
)
from cert_prep_backend.source_library.application.ports import ProcessingSteps
from cert_prep_backend.source_library.domain.source import (
    Source,
    language_hint_or_auto,
    upload_size_limit,
)
from cert_prep_backend.source_library.domain.operation import SourceOperation
from cert_prep_backend.source_library.domain.statuses import (
    SourceOperationPhase as Phase,
    SourceOperationStatus as Status,
    SourceStatus,
)

NOW = "2026-11-03T00:00:00+00:00"


def _source(**changes: object) -> Source:
    source = Source(
        id="document",
        project_id="project",
        filename="notes.pdf",
        source_kind="pdf",
        sha256="abc",
        language_hint="ja",
        page_count=1,
        has_text=True,
        status=SourceStatus.PROCESSING,
        extraction_method="none",
        ocr_device=None,
        extraction_warnings=None,
        failure_message=None,
        processed_page_count=0,
        question_count=0,
        content_profile="unknown",
        classification_detail="",
        chunks_count=0,
        created_at=NOW,
        updated_at=NOW,
    )
    return replace(source, **changes)


class FakeUpload:
    def __init__(self, content: bytes) -> None:
        self._content = content

    async def read(self, size: int = -1) -> bytes:
        piece, self._content = self._content[:size], self._content[size:]
        return piece


class FakeProjects:
    def get(self, project_id: str) -> object | None:
        return object() if project_id == "project" else None


class FakeOperations:
    def __init__(self, *, claimed: bool = True, existing_status: Status = Status.QUEUED) -> None:
        self.current = SourceOperation.claim_upload(
            operation_id="operation", project_id="project", now=NOW
        )
        if not claimed:
            self.current = replace(self.current, status=existing_status)
        self._claimed = claimed
        self.failures: list[dict] = []
        self.calls: list[str] = []

    def claim(self, project_id: str, operation_id: str) -> tuple[SourceOperation, bool]:
        return self.current, self._claimed

    def operation(self, project_id: str, operation_id: str) -> SourceOperation:
        return self.current

    def fail(self, project_id: str, operation_id: str, **failure: object) -> SourceOperation:
        self.failures.append(failure)
        self.current = replace(self.current, status=Status.FAILED, cancellable=False)
        return self.current

    def acknowledge_cancellation(self, project_id: str, operation_id: str) -> SourceOperation:
        self.calls.append("acknowledge_cancellation")
        return self.current

    def cancel(self, project_id: str, operation_id: str) -> SourceOperation:
        self.calls.append("cancel")
        return self.current


class FakeSources:
    def __init__(self, operations: FakeOperations) -> None:
        self._operations = operations
        self.stored = _source()
        self.attached: dict | None = None

    def attach_source(self, project_id: str, operation_id: str, **values: object) -> Source:
        self.attached = values
        self.stored = replace(self.stored, filename=str(values["filename"]))
        self._operations.current = self._operations.current.attach_source("document", NOW)
        return self.stored

    def source(self, project_id: str, source_id: str) -> Source:
        return self.stored

    def source_with_content(self, project_id: str, sha256: str) -> Source | None:
        return None


@dataclass(frozen=True)
class Prepared:
    raw_bytes: bytes
    kind: SourceKind = "pdf"
    canonical_suffix: str = ".pdf"
    page_count: int = 1
    duration_ms: int | None = None


class FakeFiles:
    def prepare(self, content: bytes, **limits: object) -> Prepared:
        return Prepared(raw_bytes=content)

    def store(self, *, project_id: str, sha256: str, content: bytes, canonical_suffix: str) -> str:
        return f"uploads/{sha256}{canonical_suffix}"


class FakeWork:
    def submit(self, **item: object) -> None:
        raise AssertionError("processing runs within the request in these tests")

    def cancel(self, operation_id: str) -> bool:
        return False

    def is_closed(self) -> bool:
        return False


class FakeExtraction:
    def __init__(self, sources: FakeSources, *, chunks: int = 2, error: Exception | None = None) -> None:
        self._sources = sources
        self._chunks = chunks
        self._error = error
        self.calls: list[dict] = []

    def extract(self, **request: object) -> Source:
        self.calls.append(request)
        if self._error is not None:
            raise self._error
        self._sources.stored = replace(
            self._sources.stored,
            status=SourceStatus.READY if self._chunks else SourceStatus.NO_TEXT_DETECTED,
            has_text=bool(self._chunks),
            chunks_count=self._chunks,
        )
        return self._sources.stored


class UnaskedTranslation:
    """A page source has no transcript; recordings are in test_recording_import.py."""

    def translate_transcript(self, *_args: object, **_kwargs: object) -> None:
        raise AssertionError("a page source is not translated")


class FakeImportedQuestionGeneration:
    def __init__(self) -> None:
        self.sources: list[str] = []

    def start_question_generation(self, project_id: str, source_id: str) -> None:
        self.sources.append(source_id)


@dataclass(frozen=True)
class Limits:
    max_page_source_upload_bytes: int = 64
    max_recording_upload_bytes: int = 128
    max_pdf_pages: int = 10
    max_image_pixels: int = 1000


def _import(
    operations: FakeOperations,
    sources: FakeSources,
    extraction: FakeExtraction,
    question_generation: FakeImportedQuestionGeneration,
    *,
    content: bytes = b"%PDF source",
    filename: str = "notes.pdf",
    project_id: str = "project",
) -> Source:
    return asyncio.run(
        use_cases.import_source(
            FakeProjects(),
            sources,
            operations,
            FakeFiles(),
            FakeWork(),
            ProcessingSteps(
                extraction=extraction,
                translation=UnaskedTranslation(),
                question_generation=question_generation,
            ),
            project_id=project_id,
            operation_id="operation",
            upload=FakeUpload(content),
            filename=filename,
            language_hint="xx",
            allow_same_file=False,
            limits=Limits(),
            in_background=False,
        )
    )


def _parts() -> tuple[FakeOperations, FakeSources, FakeImportedQuestionGeneration]:
    operations = FakeOperations()
    return operations, FakeSources(operations), FakeImportedQuestionGeneration()


def test_settings_read_the_upload_limits_from_the_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CERT_PREP_MAX_PAGE_SOURCE_UPLOAD_BYTES", "64")
    monkeypatch.setenv("CERT_PREP_MAX_RECORDING_UPLOAD_BYTES", "128")

    settings = Settings()

    assert settings.max_page_source_upload_bytes == 64
    assert settings.max_recording_upload_bytes == 128


def test_an_upload_is_read_until_it_passes_its_limit() -> None:
    assert asyncio.run(use_cases.receive_upload(FakeUpload(b"12345"), 5)) == b"12345"
    with pytest.raises(SourceTooLarge):
        asyncio.run(use_cases.receive_upload(FakeUpload(b"12345"), 4))


@pytest.mark.parametrize(
    ("max_bytes", "limit"), [(20 * 1024 * 1024, "20 MB"), (1536 * 1024, "1.5 MB")]
)
def test_the_size_limit_is_named_in_megabytes(max_bytes: int, limit: str) -> None:
    assert f"The limit is {limit}." in str(SourceTooLarge(max_bytes))


def test_a_recording_has_its_own_size_limit_and_unknown_hints_become_auto() -> None:
    assert upload_size_limit("talk.M4A", max_page_source_bytes=1, max_recording_bytes=9) == 9
    assert upload_size_limit("notes.pdf", max_page_source_bytes=1, max_recording_bytes=9) == 1
    assert upload_size_limit(None, max_page_source_bytes=1, max_recording_bytes=9) == 1
    assert language_hint_or_auto("ja") == "ja"
    assert language_hint_or_auto("klingon") == "auto"


@pytest.mark.parametrize(
    ("existing", "error"),
    [
        (Status.CANCELED, SourceProcessingCanceledError),
        (Status.CANCEL_REQUESTED, SourceProcessingCanceledError),
        (Status.RUNNING, SourceOperationConflictError),
    ],
)
def test_an_upload_id_in_use_is_refused_without_touching_its_operation(existing, error) -> None:
    operations = FakeOperations(claimed=False, existing_status=existing)
    sources = FakeSources(operations)

    with pytest.raises(error):
        _import(operations, sources, FakeExtraction(sources), FakeImportedQuestionGeneration())

    assert operations.failures == []
    assert sources.attached is None


def test_a_missing_project_is_not_found_before_any_claim() -> None:
    operations, sources, question_generation = _parts()

    with pytest.raises(NotFoundError):
        _import(operations, sources, FakeExtraction(sources), question_generation, project_id="gone")

    assert operations.failures == []


def test_a_claimed_upload_that_is_too_large_fails_its_operation() -> None:
    operations, sources, question_generation = _parts()

    with pytest.raises(SourceTooLarge):
        _import(operations, sources, FakeExtraction(sources), question_generation, content=b"x" * 65)

    assert operations.failures == [{"error": "Document upload did not pass validation."}]


def test_an_upload_canceled_while_it_was_validated_stops_without_a_source() -> None:
    operations, sources, question_generation = _parts()
    operations.current = replace(operations.current, status=Status.CANCEL_REQUESTED)

    with pytest.raises(SourceProcessingCanceledError):
        _import(operations, sources, FakeExtraction(sources), question_generation)

    assert sources.attached is None
    assert operations.failures == []


def test_an_import_with_chunks_starts_its_questions() -> None:
    operations, sources, question_generation = _parts()
    extraction = FakeExtraction(sources)

    source = _import(operations, sources, extraction, question_generation)

    assert isinstance(source, Source)
    assert source.chunks_count == 2
    assert question_generation.sources == ["document"]
    assert sources.attached is not None
    assert sources.attached["language_hint"] == "auto"
    assert extraction.calls[0]["source_kind"] == "pdf"
    assert extraction.calls[0]["language_hint"] == "ja"


def test_an_import_without_chunks_starts_no_questions() -> None:
    operations, sources, question_generation = _parts()

    result = _import(operations, sources, FakeExtraction(sources, chunks=0), question_generation)

    assert result.status == SourceStatus.NO_TEXT_DETECTED
    assert operations.failures == []
    assert question_generation.sources == []


def test_a_failed_extraction_records_its_message_and_propagates() -> None:
    operations, sources, question_generation = _parts()
    extraction = FakeExtraction(
        sources, error=SourceExtractionFailed("Source extraction failed.", retryable=False)
    )

    with pytest.raises(SourceExtractionFailed):
        _import(operations, sources, extraction, question_generation)

    assert operations.failures[0] == {"error": "Source extraction failed.", "retryable": False}


def test_a_canceled_extraction_is_acknowledged() -> None:
    operations, sources, question_generation = _parts()
    extraction = FakeExtraction(sources, error=SourceProcessingCanceledError("stopped"))

    source = _import(operations, sources, extraction, question_generation)

    assert isinstance(source, Source)
    assert operations.calls == ["acknowledge_cancellation"]
    assert operations.failures == []


def test_an_upload_waits_only_while_its_operation_is_queued_without_a_source() -> None:
    upload = SourceOperation.claim_upload(operation_id="o", project_id="p", now=NOW)
    upload.ensure_awaiting_upload()

    with pytest.raises(SourceProcessingCanceledError):
        replace(upload, status=Status.CANCELED).ensure_awaiting_upload()
    with pytest.raises(Exception, match="no longer available"):
        upload.attach_source("document", NOW).ensure_awaiting_upload()


def test_extraction_goes_on_only_while_the_operation_processes_that_source() -> None:
    processing = SourceOperation.claim_upload(
        operation_id="o", project_id="p", now=NOW
    ).attach_source("document", NOW)

    assert processing.phase == Phase.PROCESSING
    assert processing.is_processing("document")
    assert not processing.is_processing("other")
    assert not replace(processing, cancellable=False).is_processing("document")
    assert not replace(processing, status=Status.CANCEL_REQUESTED).is_processing("document")


@pytest.mark.parametrize(
    ("changes", "status"),
    [
        ({"status": SourceStatus.PROCESSING}, "processing"),
        ({"status": SourceStatus.READY, "chunks_count": 3}, "ready"),
        ({"status": SourceStatus.READY, "chunks_count": 0}, "no_text_detected"),
        ({"status": SourceStatus.READY, "chunks_count": 3, "has_text": False}, "no_text_detected"),
    ],
)
def test_questions_written_at_import_leave_the_source_ready_only_with_text(changes, status) -> None:
    assert _source(**changes).status_after_import_questions() == status
