"""The chunks of a source with the exam questions and passages read from all its pages.

A question can go on over a page and its passage can stand on another one, so a chunk alone does
not show them. They are read once for the whole source and go with each of its chunks.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
import re
import unicodedata

from cert_prep_backend.authoring.domain.models import SourceChunk
from cert_prep_backend.source_library.domain.exam_content import parse_jlpt_question_blocks
from cert_prep_backend.source_library.domain.exam_lettered_choices import has_lettered_choices
from cert_prep_backend.source_library.domain.exam_order_questions import order_question_texts
from cert_prep_backend.source_library.domain.exam_pages import ExamPage
from cert_prep_backend.source_library.domain.exam_passages import read_exam_passages
from cert_prep_backend.source_library.domain.exam_questions import (
    ExamQuestions,
    read_exam_questions,
)
from cert_prep_backend.source_library.domain.exam_unread_texts import questions_without_instruction

# An instruction, never a word of the text: "環境問題" and "you can choose" tell nothing.
_EXAM_INSTRUCTION = re.compile(
    r"(?<![一-鿿])問題\s*\d|選びなさい|最もよいもの|\bmondai\s*\d"
    r"|(?:^|[.:。\d])\s*choose\b",
    re.IGNORECASE | re.MULTILINE,
)


def chunks_with_exam_content(chunks: Sequence[SourceChunk]) -> list[SourceChunk]:
    """The chunks of one source, each with the questions and the passages of all its pages, and
    whether it stands beside an exam page. A recording has no passages."""

    pages = [exam_page(chunk) for chunk in chunks if chunk.page_number is not None]
    passages = read_exam_passages(pages)
    without_instruction = questions_without_instruction(pages)
    order_texts = order_question_texts(pages)
    chunks = chunks_with_questions(chunks)
    exam_pages = {chunk.page_number for chunk in chunks if is_exam_source_chunk(chunk)}
    return [
        replace(
            chunk,
            passages=passages,
            without_instruction=without_instruction,
            order_question_texts=order_texts,
            is_beside_an_exam_page=chunk.page_number is not None
            and not exam_pages.isdisjoint((chunk.page_number - 1, chunk.page_number + 1)),
        )
        for chunk in chunks
    ]


def is_exam_source_chunk(chunk: SourceChunk) -> bool:
    """Whether a page prints exam content rather than notice text or study material. A segment
    of a recording prints nothing. A page has no mark of its own when it holds only a part of a
    question that was read from the whole source, or questions with lettered choices below an
    instruction in another language."""

    if chunk.page_number is None or is_notice_chunk(chunk):
        return False
    text = chunk.raw_or_text()
    if _EXAM_INSTRUCTION.search(unicodedata.normalize("NFKC", text)):
        return True
    if has_lettered_choices(text.splitlines(), in_a_choice=False):
        return True
    if chunk.questions is not None:
        return any(
            chunk.page_number in question.page_numbers for question in chunk.questions.questions
        )
    return bool(
        parse_jlpt_question_blocks(
            text=text, page_number=chunk.page_number, chunk_index=chunk.chunk_index
        )
    )


def is_of_an_exam(chunk: SourceChunk) -> bool:
    """Whether a page prints exam content or stands beside one that does: the text of a reading
    question fills pages of its own and looks like a chapter of a textbook."""

    return is_exam_source_chunk(chunk) or chunk.is_beside_an_exam_page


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
