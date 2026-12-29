"""The chunks of a source with the exam questions and passages read from all its pages.

A question can go on over a page and its passage can stand on another one, so a chunk alone does
not show them. They are read once for the whole source and go with each of its chunks.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from cert_prep_backend.authoring.domain.models import SourceChunk
from cert_prep_backend.source_library.domain.exam_pages import ExamPage
from cert_prep_backend.source_library.domain.exam_passages import read_exam_passages
from cert_prep_backend.source_library.domain.exam_questions import (
    ExamQuestions,
    read_exam_questions,
)


def chunks_with_exam_content(chunks: Sequence[SourceChunk]) -> list[SourceChunk]:
    """The chunks of one source, each with the questions and the passages of all its pages. A
    recording has no passages."""

    pages = [exam_page(chunk) for chunk in chunks if chunk.page_number is not None]
    passages = read_exam_passages(pages)
    return [replace(chunk, passages=passages) for chunk in chunks_with_questions(chunks)]


def chunks_with_questions(chunks: Sequence[SourceChunk]) -> list[SourceChunk]:
    """The chunks, each with the questions of its source. A time chunk or one of no known source
    is read alone, and the notices of a booklet are left out."""

    pages: dict[str, list[ExamPage]] = {}
    for chunk in chunks:
        if not is_notice_chunk(chunk):
            pages.setdefault(_read_together(chunk), []).append(exam_page(chunk))
    read = {key: read_exam_questions(together) for key, together in pages.items()}
    return [
        replace(chunk, questions=read.get(_read_together(chunk), ExamQuestions()))
        for chunk in chunks
    ]


def _read_together(chunk: SourceChunk) -> str:
    if chunk.page_number is None or not chunk.source_id:
        return f"chunk:{chunk.id}"
    return f"source:{chunk.source_id}"


def exam_page(chunk: SourceChunk) -> ExamPage:
    return ExamPage(chunk.page_number, chunk.chunk_index, chunk.raw_or_text())


def is_notice_chunk(chunk: SourceChunk) -> bool:
    text = chunk.raw_or_text().lower()
    rejected_markers = (
        "this test paper has multiple versions",
        "the questions are the same, but the fonts and layouts differ",
        "official wechat",
        "複数のバージョン",
    )
    return any(marker in text for marker in rejected_markers)
