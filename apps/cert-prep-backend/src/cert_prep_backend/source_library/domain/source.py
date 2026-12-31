"""The Source aggregate: an imported PDF, image or recording, its chunks and its
content profile."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import PurePath
from typing import Final

from cert_prep_contracts.sources import SourceKind as SourceKind
from cert_prep_contracts.transcription import TranscriptSegment

from cert_prep_backend.source_library.domain.exam_content import ContentProfileValue
from cert_prep_backend.source_library.domain.exceptions import SourceUnavailable
from cert_prep_backend.source_library.domain.statuses import (
    ExtractionMethodValue,
    SourceStatus as Status,
    SourceStatusValue,
)


SourceStatus = SourceStatusValue

AUDIO_MEDIA_TYPES: Final = {".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4"}
MARKDOWN_UNAVAILABLE: Final = "markdown_unavailable"
AUDIO_SOURCE_UNAVAILABLE: Final = "audio_source_unavailable"
_FAILED_OR_CANCELED: Final = frozenset(
    {
        Status.CANCEL_REQUESTED,
        Status.CANCELED,
        Status.EXTRACTION_FAILED,
        Status.TRANSCRIPTION_FAILED,
    }
)
LANGUAGE_HINTS: Final = frozenset({"auto", "ja", "zh-Hant", "zh-Hans", "en", "mixed"})


def language_hint_or_auto(language_hint: str) -> str:
    """The language hint a source keeps: one the app knows, otherwise auto."""

    return language_hint if language_hint in LANGUAGE_HINTS else "auto"


def upload_size_limit(
    filename: str | None, *, max_page_source_bytes: int, max_recording_bytes: int
) -> int:
    """The size limit of an upload: a recording, judged by its file name, has its own."""

    is_recording = PurePath(filename or "").suffix.lower() in AUDIO_MEDIA_TYPES
    return max_recording_bytes if is_recording else max_page_source_bytes


@dataclass(frozen=True, slots=True)
class SourceFile:
    filename: str
    sha256: str
    storage_path: str
    content: bytes | None = None


@dataclass(frozen=True, slots=True)
class ExtractedPage:
    page_number: int
    text: str
    source_excerpt: str
    extraction_method: ExtractionMethodValue
    raw_text: str = ""
    line_start: int | None = None
    line_end: int | None = None
    line_count: int = 0
    content_profile: ContentProfileValue = "unknown"


@dataclass(frozen=True, slots=True)
class PageExtraction:
    page_count: int
    pages: tuple[ExtractedPage, ...]
    status: SourceStatusValue
    extraction_method: ExtractionMethodValue
    ocr_device: str | None
    extraction_warnings: str | None
    processed_page_count: int

    @property
    def has_text(self) -> bool:
        return bool(self.pages)


@dataclass(frozen=True, slots=True)
class Transcript:
    """What a recording was transcribed to, and with what."""

    segments: tuple[TranscriptSegment, ...]
    model: str
    device: str | None
    warning: str | None
    extraction_provenance: str | None = None


@dataclass(frozen=True, slots=True)
class Source:
    id: str
    project_id: str
    filename: str
    sha256: str
    language_hint: str
    # Only a PDF or image has pages: a recording's page_count and processed_page_count are
    # None, as the database's CHECK on source_kind requires.
    page_count: int | None
    has_text: bool
    status: SourceStatusValue
    extraction_method: ExtractionMethodValue
    ocr_device: str | None
    extraction_warnings: str | None
    failure_message: str | None
    processed_page_count: int | None
    question_count: int
    content_profile: ContentProfileValue
    classification_detail: str
    chunks_count: int
    created_at: str
    updated_at: str
    source_kind: SourceKind
    duration_ms: int | None = None
    transcription_status: str = "not_applicable"
    translation_status: str = "not_applicable"
    configured_transcription_model: str | None = None
    effective_transcription_model: str | None = None
    transcription_device: str | None = None
    transcription_warning: str | None = None
    extraction_provenance: str | None = None
    failure_retryable: bool | None = None

    def ensure_markdown_exportable(self) -> None:
        """Only a PDF whose processing has completed has a Markdown projection."""

        if self.source_kind != "pdf":
            raise SourceUnavailable(
                MARKDOWN_UNAVAILABLE,
                "Markdown projection is currently available for PDF documents only.",
            )
        if self.status != "ready":
            raise SourceUnavailable(
                MARKDOWN_UNAVAILABLE,
                "Markdown projection is available after document processing completes.",
            )

    def status_after_questions(self) -> str:
        """The status a source has once the learner's questions were written: still processing if
        it was, ready otherwise."""

        return "processing" if self.status == "processing" else "ready"

    def status_after_import_questions(self) -> str:
        """The status a source has once questions were written while it was imported: still
        processing if it was, ready when it has text and chunks, no_text_detected otherwise."""

        if self.status == "processing":
            return "processing"
        return "ready" if self.has_text and self.chunks_count > 0 else "no_text_detected"

    def has_content(self, sha256: str) -> bool:
        """Whether adding a file of this content would only copy the source. One that failed or
        was canceled keeps nobody from adding its file again."""

        return self.sha256 == sha256 and self.status not in _FAILED_OR_CANCELED

    @property
    def is_transcribed(self) -> bool:
        """A recording whose transcript is finished, translated or not."""

        return self.source_kind == "recording" and self.transcription_status == "succeeded"

    def ensure_playable(self) -> None:
        """Only a recording has a source that can be played."""

        if self.source_kind != "recording":
            raise SourceUnavailable(
                AUDIO_SOURCE_UNAVAILABLE, "Only recordings have a playable source."
            )


@dataclass(frozen=True, slots=True)
class SourceChunk:
    id: str
    source_id: str
    # A page chunk's page (from 1); None for a time chunk, which start_ms and end_ms locate.
    page_number: int | None
    chunk_index: int
    text: str
    raw_text: str
    line_start: int | None
    line_end: int | None
    line_count: int
    source_excerpt: str
    extraction_method: ExtractionMethodValue
    content_profile: ContentProfileValue
    created_at: str
    locator_kind: str = "page"
    start_ms: int | None = None
    end_ms: int | None = None
    source_revision: int = 1
    translated_text: str | None = None
    translation_source_revision: int | None = None

    @property
    def translation_stale(self) -> bool:
        """An audio transcript chunk edited since its translation was made."""

        return self.locator_kind == "time" and self.translation_source_revision != self.source_revision


def edited_transcript_text(text: str) -> str:
    """The text a transcript chunk is edited to: trimmed, and never empty."""

    normalized = text.strip()
    if not normalized:
        raise ValueError("Transcript text must not be empty.")
    return normalized

@dataclass(frozen=True, slots=True)
class MarkdownProjection:
    """A ready PDF with the chunks its Markdown is rendered from; never without chunks."""

    source: Source
    chunks: tuple[SourceChunk, ...]

    def __post_init__(self) -> None:
        self.source.ensure_markdown_exportable()
        if not self.chunks:
            raise SourceUnavailable(
                MARKDOWN_UNAVAILABLE,
                "Markdown projection requires at least one persisted document chunk.",
            )
