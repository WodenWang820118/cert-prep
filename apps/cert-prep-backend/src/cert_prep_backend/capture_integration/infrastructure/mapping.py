"""Deterministic adapters from CaptureDocument into Cert Prep persistence inputs."""

from __future__ import annotations

from collections.abc import Mapping, Sequence

from cert_prep_contracts.transcription import TranscriptSegment

from capture_runtime_client import (
    CaptureDocument,
    RawCapture,
)
from cert_prep_backend.capture_integration.infrastructure.host_models import CaptureReview
from cert_prep_backend.capture_integration.application.ocr_summary import (
    validate_ocr_projection_provenance,
)
from cert_prep_backend.capture_integration.infrastructure.review import reviewed_text_overrides
from cert_prep_backend.source_library.domain.exam_blanks import (
    LinedPage,
    PrintedLine,
    RecognizedLine,
    line_texts_with_blanks,
)
from cert_prep_backend.source_library.domain.exam_content import classify_exam_text, line_metadata
from cert_prep_backend.source_library.domain.source import (
    ExtractedPage,
    PageExtraction,
    Transcript,
)


def capture_document_to_page_extraction(
    document: CaptureDocument,
    *,
    review: CaptureReview | None = None,
    ocr_projection: object | None = None,
) -> PageExtraction:
    overrides = (
        reviewed_text_overrides(
            RawCapture(
                schema_version=document.schema_version,
                diagnostic_only=True,
                source=document.source,
                segments=document.raw_segments,
                source_text=document.source_text,
                extraction_engine=document.extraction_engine,
                warnings=document.warnings,
                created_at=document.created_at,
            ),
            review,
        )
        if review is not None
        else {}
    )
    pages: dict[int, list[tuple[str, str]]] = {}
    for block in document.blocks:
        if block.locator.kind != "page":
            raise ValueError("Document capture contains a non-page locator")
        reviewed = overrides.get(block.source_segment_id, block.target_text)
        pages.setdefault(block.locator.page, []).append((block.source_text, reviewed))
    projection_pages = {
        getattr(page, "page"): page
        for page in (
            getattr(ocr_projection, "pages", [])
            if ocr_projection is not None
            else []
        )
    }
    extracted_pages: list[ExtractedPage] = []
    extraction_method = _ocr_only_extraction_method(document)
    if ocr_projection is not None:
        validate_ocr_projection_provenance(
            ocr_projection,
            expected_engine=document.extraction_engine.engine,
        )
    reported = _texts_with_reported_lines(projection_pages)
    for page_number in sorted(pages):
        projection_page = projection_pages.get(page_number)
        if ocr_projection is not None and projection_page is None:
            raise ValueError("Capture OCR projection is missing a persisted page")
        raw_text = "\n".join(source for source, _reviewed in pages[page_number])
        if projection_page is not None:
            raw_text = str(getattr(projection_page, "text", ""))
        source_text = "\n".join(reviewed for _source, reviewed in pages[page_number])
        raw_text, source_text = _apply_reported_lines(
            page_number, raw_text, source_text, reported
        )
        lines = line_metadata(source_text)
        classification = classify_exam_text(source_text)
        extracted_pages.append(
            ExtractedPage(
                page_number=page_number,
                text=source_text,
                raw_text=raw_text,
                source_excerpt=source_text[:500],
                extraction_method=extraction_method,
                line_start=lines.line_start,
                line_end=lines.line_end,
                line_count=lines.line_count,
                content_profile=classification.content_profile,
            )
        )

    projection_warnings = (
        [str(value) for value in getattr(ocr_projection, "warnings", [])]
        if ocr_projection is not None
        else []
    )
    warnings = "; ".join((*document.warnings, *projection_warnings)) or None
    projection_provenance = (
        getattr(ocr_projection, "provenance", None)
        if ocr_projection is not None
        else None
    )
    ocr_device = (
        getattr(projection_provenance, "device", None)
        if projection_provenance is not None
        else document.extraction_engine.device
    )
    page_count = (
        int(getattr(ocr_projection, "processed_page_count"))
        if ocr_projection is not None
        else max(pages, default=0)
    )
    return PageExtraction(
        page_count=page_count,
        pages=tuple(extracted_pages),
        status="ready" if extracted_pages else "no_text_detected",
        extraction_method=extraction_method,
        ocr_device=ocr_device,
        extraction_warnings=warnings,
        processed_page_count=page_count if ocr_projection is not None else len(pages),
    )


def capture_document_to_transcript(
    document: CaptureDocument, *, extraction_provenance: str
) -> Transcript:
    segments: list[TranscriptSegment] = []
    for block in document.blocks:
        if block.locator.kind != "time":
            raise ValueError("Audio capture contains a non-time locator")
        segments.append(
            TranscriptSegment(
                start_ms=block.locator.start_ms,
                end_ms=block.locator.end_ms,
                text=block.source_text,
            )
        )
    return Transcript(
        segments=tuple(segments),
        model=document.extraction_engine.model,
        device=document.extraction_engine.device,
        warning="; ".join(document.warnings) or None,
        extraction_provenance=extraction_provenance,
    )


def _texts_with_reported_lines(
    projection_pages: Mapping[int, object],
) -> tuple[dict[int, tuple[str, ...]], dict[int, tuple[str, ...]]]:
    """The lines after blanks are written, and the lines the boxes had.

    A question about the order of words can go on over the next page, so every page is read
    before any page is stored. Without reported lines there is nothing to write.
    """

    if not any(_has_reported_lines(page) for page in projection_pages.values()):
        return {}, {}
    lined = [
        _lined_page(number, page)
        for number, page in sorted(projection_pages.items())
        if getattr(page, "boxes", ())
    ]
    if not lined:
        return {}, {}
    originals = {page.page_number: tuple(line.text for line in page.lines) for page in lined}
    return line_texts_with_blanks(lined), originals


def _has_reported_lines(page: object) -> bool:
    return bool(getattr(page, "unwritten_lines", ()) or ())


def _lined_page(number: int, page: object) -> LinedPage:
    boxes = tuple(getattr(page, "boxes", ()) or ())
    printed = getattr(page, "unwritten_lines", ()) or ()
    return LinedPage(
        number,
        tuple(_recognized_line(box) for box in boxes),
        tuple(_printed_line(line) for line in printed),
    )


def _recognized_line(box: object) -> RecognizedLine:
    left, right, top, bottom = _frame(tuple(getattr(box, "polygon", ()) or ()))
    return RecognizedLine(str(getattr(box, "text", "")), left, right, top, bottom)


def _frame(polygon: Sequence[object]) -> tuple[float, float, float, float]:
    """The box around a line: its left, right, top and bottom."""

    if len(polygon) < 4:
        return 0.0, 0.0, 0.0, 0.0
    return (
        min(_coord(polygon[0], "x"), _coord(polygon[3], "x")),
        max(_coord(polygon[1], "x"), _coord(polygon[2], "x")),
        (_coord(polygon[0], "y") + _coord(polygon[1], "y")) / 2,
        (_coord(polygon[2], "y") + _coord(polygon[3], "y")) / 2,
    )


def _coord(point: object, axis: str) -> float:
    return float(getattr(point, axis))


def _printed_line(line: object) -> PrintedLine:
    start, end = getattr(line, "start"), getattr(line, "end")
    place = getattr(line, "text_position", None)
    box_index = offset = None
    if place is not None:
        box_index = int(place.box_index)
        offset = int(place.offset)
    return PrintedLine(
        float(start.x),
        float(end.x),
        (float(start.y) + float(end.y)) / 2,
        box_index,
        offset,
    )


def _apply_reported_lines(
    page_number: int,
    raw_text: str,
    source_text: str,
    reported: tuple[dict[int, tuple[str, ...]], dict[int, tuple[str, ...]]],
) -> tuple[str, str]:
    written, originals = reported
    new_lines = written.get(page_number)
    if new_lines is None:
        return raw_text, source_text
    boxes = originals[page_number]
    return (
        _with_written_lines(raw_text, new_lines, boxes),
        _with_written_lines(source_text, new_lines, boxes),
    )


def _with_written_lines(
    text: str, new_lines: tuple[str, ...], box_texts: tuple[str, ...]
) -> str:
    """The text with its lines replaced, when it is still what was recognised. A learner's
    correction is kept, and so are empty lines."""

    if _nonempty(text) != box_texts:
        return text
    return _replace_nonempty_lines(text, new_lines)


def _nonempty(text: str) -> tuple[str, ...]:
    return tuple(line for line in text.splitlines() if line.strip())


def _replace_nonempty_lines(text: str, new_lines: tuple[str, ...]) -> str:
    parts = text.splitlines(keepends=True)
    indexes = [index for index, part in enumerate(parts) if part.strip()]
    if len(indexes) != len(new_lines):
        return text
    for index, line in zip(indexes, new_lines, strict=True):
        parts[index] = f"{line}{_ending(parts[index])}"
    return "".join(parts)


def _ending(part: str) -> str:
    if part.endswith("\r\n"):
        return "\r\n"
    if part.endswith("\n") or part.endswith("\r"):
        return part[-1]
    return ""


def _ocr_only_extraction_method(document: CaptureDocument) -> str:
    if document.extraction_engine.engine != "text-recognition":
        raise ValueError(
            "Capture document extraction provenance violates the OCR-only contract."
        )
    return "text_recognition"


__all__ = [
    "capture_document_to_page_extraction",
    "capture_document_to_transcript",
]
