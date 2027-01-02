"""Reported blank lines written into a page as it is imported. All text is invented."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace

from capture_runtime_client import CaptureDocument, RawCapture

from cert_prep_backend.capture_integration.infrastructure.mapping import (
    capture_document_to_page_extraction,
)
from cert_prep_backend.source_library.domain.exam_content import classify_exam_text, line_metadata
from cert_prep_backend.source_library.domain.source import ExtractedPage
from conftest import _test_ocr_projection

NOW = datetime(2026, 7, 20, 4, 0, tzinfo=UTC)
INSTRUCTION = "問題2 ★に入る最もよいものを一つ選びなさい。"
CHOICES = ("1 朝", "2 昼", "3 夜", "4 朝方")
FILL = "問題4 空欄に入るものを一つ選びなさい。"
LETTERS = ("(A) 新聞", "(B) 牛乳", "(C) 音楽", "(D) 映画")


def test_a_row_keeps_the_star_recognition_read() -> None:
    question = "8 猫は★寝る。"
    star = question.index("★")
    boxes = (
        _box(INSTRUCTION, 0, 420, 0, 20),
        _box(question, 0, 400, 40, 60),
        *_choice_boxes(),
    )
    reported = (
        _reported(20, 60, 60, 1, star),
        _reported(70, 110, 60, 1, star),
        _reported(180, 220, 60, 1, star + 1),
    )

    page = _page(boxes, reported)

    assert page.raw_text == "\n".join(
        (INSTRUCTION, "8 猫は ____ ____ ★ ____ 寝る。", *CHOICES)
    )
    assert page.text == page.raw_text


def test_a_missing_star_is_written_between_two_blanks() -> None:
    boxes = (
        _box(INSTRUCTION, 0, 420, 0, 20),
        _box("8 猫は昼に寝る。", 0, 400, 40, 60),
        *_choice_boxes(),
    )
    reported = (
        _reported(20, 60, 90),
        _reported(70, 110, 90),
        _reported(180, 220, 90),
    )

    page = _page(boxes, reported)

    assert page.raw_text.splitlines()[1] == "8 猫は昼に寝る。 ____ ____ ★ ____"
    assert page.text == page.raw_text


def test_a_fill_in_question_gets_a_blank_in_the_middle_and_at_the_end() -> None:
    stem = "1. 彼女は毎朝を読む。"
    boxes = (
        _box(FILL, 0, 400, 0, 20),
        _box(stem, 0, 400, 40, 60),
        *(
            _box(text, 0, 200, 80 + index * 24, 100 + index * 24)
            for index, text in enumerate(LETTERS)
        ),
    )
    reported = (
        _reported(80, 120, 55, 1, stem.index("を")),
        _reported(220, 260, 55, 1, len(stem)),
    )

    page = _page(boxes, reported)

    assert page.text.splitlines()[1] == "1. 彼女は毎朝 ____ を読む。 ____"
    assert page.raw_text == page.text


def test_a_corrected_text_stays_while_the_recognised_text_gains_the_blank() -> None:
    question = "8 猫は★寝る。"
    star = question.index("★")
    boxes = (
        _box(INSTRUCTION, 0, 420, 0, 20),
        _box(question, 0, 400, 40, 60),
        *_choice_boxes(),
    )
    reported = (
        _reported(20, 60, 60, 1, star),
        _reported(70, 110, 60, 1, star),
        _reported(180, 220, 60, 1, star + 1),
    )
    correction = "她把這句改成每天早上看報。"

    page = _page(boxes, reported, target=correction)
    recognised = line_metadata(page.raw_text)

    assert page.text == correction
    assert page.source_excerpt == correction
    assert page.line_count == 1
    assert page.line_start == 1
    assert page.line_end == 1
    assert page.line_count != recognised.line_count
    assert page.content_profile == classify_exam_text(page.text).content_profile
    assert "____" in page.raw_text


def test_an_empty_line_in_an_unchanged_text_stays() -> None:
    question = "8 猫は★寝る。"
    star = question.index("★")
    boxes = (
        _box(INSTRUCTION, 0, 420, 0, 20),
        _box(question, 0, 400, 40, 60),
        *_choice_boxes(),
    )
    reported = (
        _reported(20, 60, 60, 1, star),
        _reported(70, 110, 60, 1, star),
        _reported(180, 220, 60, 1, star + 1),
    )
    recognised = "\n".join(box.text for box in boxes)
    target = boxes[0].text + "\n\n" + "\n".join(box.text for box in boxes[1:])

    page = _page(boxes, reported, target=target)

    assert page.raw_text == "\n".join(
        (INSTRUCTION, "8 猫は ____ ____ ★ ____ 寝る。", *CHOICES)
    )
    assert page.text == INSTRUCTION + "\n\n" + page.raw_text.split("\n", 1)[1]
    assert "\n\n" not in page.raw_text
    assert recognised != page.raw_text


def test_a_line_on_other_material_changes_nothing() -> None:
    lines = ("四月のノート", "天気と予定")
    boxes = (
        _box(lines[0], 0, 200, 0, 20),
        _box(lines[1], 0, 200, 40, 60),
    )
    document, raw = _capture(tuple(box.text for box in boxes))
    projection = _test_ocr_projection(raw, "capture-1")
    projection.pages[0].boxes = boxes
    before = capture_document_to_page_extraction(document, ocr_projection=projection)
    projection.pages[0].unwritten_lines = (_reported(10, 180, 30),)

    after = capture_document_to_page_extraction(document, ocr_projection=projection)

    assert after == before


def test_missing_or_empty_reported_lines_leave_every_field() -> None:
    document, raw = _capture(("四月のノート",), "四月のノート")
    projection = _test_ocr_projection(raw, "capture-1")
    projection.pages[0].text = "ページの文字"
    bare = capture_document_to_page_extraction(document, ocr_projection=projection)
    projection.pages[0].boxes = (_box("別の行", 0, 80, 0, 20),)

    assert capture_document_to_page_extraction(document, ocr_projection=projection) == bare

    projection.pages[0].unwritten_lines = ()
    assert capture_document_to_page_extraction(document, ocr_projection=projection) == bare

    projection.pages[0].unwritten_lines = None
    assert capture_document_to_page_extraction(document, ocr_projection=projection) == bare

    del projection.pages[0].unwritten_lines
    assert capture_document_to_page_extraction(document, ocr_projection=projection) == bare


def test_a_document_without_a_projection_keeps_the_block_text() -> None:
    document, _raw = _capture(("四月のノート",), "学習者の文")

    page = capture_document_to_page_extraction(document).pages[0]

    assert page.raw_text == "四月のノート"
    assert page.text == "学習者の文"
    assert page.source_excerpt == "学習者の文"
    assert page.line_count == line_metadata(page.text).line_count
    assert page.content_profile == classify_exam_text(page.text).content_profile


def _page(
    boxes: tuple[SimpleNamespace, ...],
    reported: tuple[SimpleNamespace, ...],
    target: str | None = None,
) -> ExtractedPage:
    lines = tuple(box.text for box in boxes)
    document, raw = _capture(lines, "\n".join(lines) if target is None else target)
    projection = _test_ocr_projection(raw, "capture-1")
    projection.pages[0].boxes = boxes
    projection.pages[0].unwritten_lines = reported
    return capture_document_to_page_extraction(document, ocr_projection=projection).pages[0]


def _capture(
    lines: tuple[str, ...], target: str | None = None
) -> tuple[CaptureDocument, RawCapture]:
    source = "\n".join(lines)
    reviewed = source if target is None else target
    raw_payload = {
        "schemaVersion": "2",
        "diagnosticOnly": True,
        "source": {
            "sha256": "a" * 64,
            "fileName": "sample.pdf",
            "mediaType": "application/pdf",
            "bytes": 42,
        },
        "segments": [
            {
                "segmentId": "page-1",
                "order": 0,
                "locator": {"kind": "page", "page": 1},
                "text": source,
            }
        ],
        "sourceText": source,
        "extractionEngine": {
            "engine": "text-recognition",
            "model": "ocr-v1",
            "digest": f"sha256:{'b' * 64}",
            "device": "igpu",
        },
        "warnings": [],
        "createdAt": NOW.isoformat(),
    }
    document_payload = {
        "schemaVersion": "2",
        "source": raw_payload["source"],
        "rawSegments": raw_payload["segments"],
        "blocks": [
            {
                "blockId": "block-1",
                "order": 0,
                "type": "paragraph",
                "sourceSegmentId": "page-1",
                "locator": {"kind": "page", "page": 1},
                "sourceText": source,
                "targetText": reviewed,
            }
        ],
        "sourceText": source,
        "targetText": reviewed,
        "extractionEngine": raw_payload["extractionEngine"],
        "structuringEngine": {
            "engine": "ollama",
            "model": "cert-prep-qwen",
            "digest": f"sha256:{'c' * 64}",
        },
        "warnings": [],
        "createdAt": raw_payload["createdAt"],
        "completedAt": NOW.isoformat(),
    }
    return (
        CaptureDocument.model_validate(document_payload),
        RawCapture.model_validate(raw_payload),
    )


def _choice_boxes(top: float = 220) -> tuple[SimpleNamespace, ...]:
    return tuple(
        _box(text, 0, 200, top + index * 24, top + index * 24 + 20)
        for index, text in enumerate(CHOICES)
    )


def _box(text: str, left: float, right: float, top: float, bottom: float) -> SimpleNamespace:
    return SimpleNamespace(
        text=text,
        polygon=(
            SimpleNamespace(x=left, y=top),
            SimpleNamespace(x=right, y=top),
            SimpleNamespace(x=right, y=bottom),
            SimpleNamespace(x=left, y=bottom),
        ),
    )


def _reported(
    left: float,
    right: float,
    y: float,
    box_index: int | None = None,
    offset: int | None = None,
) -> SimpleNamespace:
    position = None
    if box_index is not None:
        position = SimpleNamespace(box_index=box_index, offset=offset)
    return SimpleNamespace(
        start=SimpleNamespace(x=left, y=y),
        end=SimpleNamespace(x=right, y=y),
        text_position=position,
    )
