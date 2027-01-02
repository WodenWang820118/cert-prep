"""Reported blank lines written into a page as it is imported. All text is invented."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime
import json
from typing import Any

import pytest
from capture_runtime_client import (
    CAPTURE_RUNTIME_VERSION,
    CaptureDocument,
    CaptureOcrProjection,
    RawCapture,
)

from cert_prep_backend.capture_integration.infrastructure.mapping import (
    capture_document_to_page_extraction,
)
from cert_prep_backend.source_library.domain.exam_content import classify_exam_text, line_metadata
from cert_prep_backend.source_library.domain.source import ExtractedPage

NOW = datetime(2026, 7, 20, 4, 0, tzinfo=UTC)
INSTRUCTION = "問題2 ★に入る最もよいものを一つ選びなさい。"
CHOICES = ("1 朝", "2 昼", "3 夜", "4 朝方")
FILL = "問題4 空欄に入るものを一つ選びなさい。"
LETTERS = ("(A) 新聞", "(B) 牛乳", "(C) 音楽", "(D) 映画")
SIDE = 1000

type Box = dict[str, Any]
type Line = dict[str, Any]
type Turn = Callable[[float, float], tuple[float, float]]

TURNS: dict[str, Turn] = {
    "right": lambda x, y: (SIDE - y, x),
    "upside-down": lambda x, y: (SIDE - x, SIDE - y),
    "left": lambda x, y: (y, SIDE - x),
}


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
    recognised = "\n".join(box["text"] for box in boxes)
    target = boxes[0]["text"] + "\n\n" + "\n".join(box["text"] for box in boxes[1:])

    page = _page(boxes, reported, target=target)

    assert page.raw_text == "\n".join(
        (INSTRUCTION, "8 猫は ____ ____ ★ ____ 寝る。", *CHOICES)
    )
    assert page.text == INSTRUCTION + "\n\n" + page.raw_text.split("\n", 1)[1]
    assert "\n\n" not in page.raw_text
    assert recognised != page.raw_text


def test_a_line_on_other_material_changes_nothing() -> None:
    boxes = (
        _box("四月のノート", 0, 200, 0, 20),
        _box("天気と予定", 0, 200, 40, 60),
    )

    assert _page(boxes, (_reported(10, 180, 30),)) == _page(boxes, ())


def test_a_page_without_reported_lines_keeps_the_text_of_the_projection() -> None:
    document, raw = _capture(("四月のノート",))
    projection = _projection(raw, (_box("別の行", 0, 80, 0, 20),), (), text="ページの文字")

    page = capture_document_to_page_extraction(document, ocr_projection=projection).pages[0]

    assert page.raw_text == "ページの文字"
    assert page.text == "四月のノート"


@pytest.mark.parametrize("turn", TURNS.values(), ids=TURNS)
def test_a_turned_page_keeps_the_places_named_in_its_text(turn: Turn) -> None:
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

    page = _page(_turned_boxes(boxes, turn), _turned_lines(reported, turn))

    assert page == _page(boxes, reported)
    assert page.text.splitlines()[1] == "8 猫は ____ ____ ★ ____ 寝る。"


@pytest.mark.parametrize("turn", TURNS.values(), ids=TURNS)
def test_a_turned_page_gets_no_blank_or_star_from_its_geometry(turn: Turn) -> None:
    questions = ("8 猫は昼に寝る。", "9 犬は庭で遊ぶ。", "10 鳥は空を飛ぶ。")
    # A scan is never quite straight: the corners of a line lie a little apart.
    boxes = (
        _box(INSTRUCTION, 0, 420, 0, 20, slant=2),
        *(
            _box(text, 0, 400, 40 + index * 60, 60 + index * 60, slant=2)
            for index, text in enumerate(questions)
        ),
        _box(CHOICES[0], 0, 200, 250, 270, slant=2),
    )
    reported = (
        *(_reported(179, 219, 60 + index * 60, index + 1, 4) for index in range(3)),
        _reported(40, 80, 285),
    )

    page = _page(_turned_boxes(boxes, turn), _turned_lines(reported, turn))

    assert page.text == "\n".join(
        (INSTRUCTION, *(_with_blank(text, 4) for text in questions), CHOICES[0])
    )


def test_a_document_without_a_projection_keeps_the_block_text() -> None:
    document, _raw = _capture(("四月のノート",), "学習者の文")

    page = capture_document_to_page_extraction(document).pages[0]

    assert page.raw_text == "四月のノート"
    assert page.text == "学習者の文"
    assert page.source_excerpt == "学習者の文"
    assert page.line_count == line_metadata(page.text).line_count
    assert page.content_profile == classify_exam_text(page.text).content_profile


def _page(
    boxes: tuple[Box, ...], reported: tuple[Line, ...], target: str | None = None
) -> ExtractedPage:
    lines = tuple(box["text"] for box in boxes)
    document, raw = _capture(lines, target)
    projection = _projection(raw, boxes, reported, text="\n".join(lines))
    return capture_document_to_page_extraction(document, ocr_projection=projection).pages[0]


def _projection(
    raw: RawCapture, boxes: tuple[Box, ...], reported: tuple[Line, ...], *, text: str
) -> CaptureOcrProjection:
    """The projection as the client reads it from the answer of the runtime."""

    provenance = {
        "status": "resolved",
        "engine": "text-recognition",
        "model": "ocr-v1",
        "modelDigest": f"sha256:{'b' * 64}",
        "device": "igpu",
        "profileId": "profile-1",
        "profileSpecSha256": "c" * 64,
    }
    page = {
        "page": 1,
        "status": "recognized",
        "raster": {"width": SIDE, "height": SIDE, "scale": 1, "coordinateSystem": "pixel"},
        "text": text,
        "boxes": boxes,
        "confidence": 0.9,
        "unwrittenLines": reported,
        "provenance": provenance,
    }
    answer = {
        "apiVersion": "2.0",
        "schemaVersion": "3",
        "captureId": "capture-1",
        "status": "completed",
        "source": raw.source.model_dump(mode="json", by_alias=True),
        "pages": [page],
        "processedPageCount": 1,
        "runtimeVersion": CAPTURE_RUNTIME_VERSION,
        "contractSetSha256": "d" * 64,
        "provenance": provenance,
        "createdAt": NOW.isoformat(),
    }
    return CaptureOcrProjection.model_validate_json(json.dumps(answer))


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


def _choice_boxes(top: float = 220) -> tuple[Box, ...]:
    return tuple(
        _box(text, 0, 200, top + index * 24, top + index * 24 + 20)
        for index, text in enumerate(CHOICES)
    )


def _box(
    text: str, left: float, right: float, top: float, bottom: float, *, slant: float = 0
) -> Box:
    corners = (
        (left + slant, top),
        (right, top + slant),
        (right - slant, bottom),
        (left, bottom - slant),
    )
    return {"text": text, "confidence": 0.9, "polygon": [_point(x, y) for x, y in corners]}


def _reported(
    left: float,
    right: float,
    y: float,
    box_index: int | None = None,
    offset: int | None = None,
) -> Line:
    position = None if box_index is None else {"boxIndex": box_index, "offset": offset}
    return {"start": _point(left, y), "end": _point(right, y), "textPosition": position}


def _point(x: float, y: float) -> dict[str, float]:
    return {"x": x, "y": y}


def _turned_boxes(boxes: tuple[Box, ...], turn: Turn) -> tuple[Box, ...]:
    return tuple(
        {**box, "polygon": [_turned(point, turn) for point in box["polygon"]]} for box in boxes
    )


def _turned_lines(lines: tuple[Line, ...], turn: Turn) -> tuple[Line, ...]:
    return tuple(
        {**line, "start": _turned(line["start"], turn), "end": _turned(line["end"], turn)}
        for line in lines
    )


def _turned(point: dict[str, float], turn: Turn) -> dict[str, float]:
    return _point(*turn(point["x"], point["y"]))


def _with_blank(text: str, offset: int) -> str:
    return f"{text[:offset]} ____ {text[offset:]}"
