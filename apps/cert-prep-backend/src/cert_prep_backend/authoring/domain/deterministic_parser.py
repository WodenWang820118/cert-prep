from __future__ import annotations

from collections.abc import Sequence

from cert_prep_backend.source_library.domain.exam_content import (
    ParsedQuestionBlock,
    parse_jlpt_question_blocks,
    question_blocks,
)
from cert_prep_backend.authoring.domain.exam_chunks import (
    chunks_with_questions,
    exam_page,
    is_notice_chunk,
)
from cert_prep_backend.authoring.domain.models import (
    AnswerKeySource,
    QuestionSuggestion,
    SourceChunk,
)
from cert_prep_backend.authoring.domain.question_passages import with_passage


MAX_PROMPT_SOURCE_CHARS = 3_000
MAX_PROMPT_CHUNKS = 6


def source_text_and_chunks_for_prompt(
    chunks: Sequence[SourceChunk],
    limit: int,
) -> tuple[str, tuple[SourceChunk, ...]]:
    """Build prompt text and return only the chunks actually represented in it."""

    sections: list[str] = []
    selected_chunks: list[SourceChunk] = []
    used_chars = 0
    max_chunks = max(1, min(MAX_PROMPT_CHUNKS, max(1, limit)))
    candidates = [chunk for chunk in chunks if is_exam_source_chunk(chunk)]
    if not candidates:
        candidates = list(chunks)

    for chunk in candidates:
        if len(sections) >= max_chunks:
            break
        text = chunk.raw_or_text().strip()
        if not text:
            continue
        section = f"[[chunk_id:{chunk.id} {chunk.locator_label()}]]\n{text}"
        remaining = MAX_PROMPT_SOURCE_CHARS - used_chars
        if remaining <= 0:
            break
        if len(section) > remaining:
            if not sections:
                section = section[:remaining]
            else:
                break
        sections.append(section)
        selected_chunks.append(chunk)
        used_chars += len(section)
    return "\n\n".join(sections), tuple(selected_chunks)


def is_exam_source_chunk(chunk: SourceChunk) -> bool:
    """Whether a chunk looks like exam content rather than notice text. A page has no marker of
    its own when it holds only a part of a question that was read from the whole source."""

    text = chunk.raw_or_text().lower()
    if is_notice_chunk(chunk):
        return False
    exam_markers = (
        "\u554f\u984c",
        "\u9078\u3073\u306a\u3055\u3044",
        "\u6700\u3082\u3088\u3044",
        "mondai",
        "choose",
    )
    if any(marker in text for marker in exam_markers):
        return True
    if chunk.questions is not None:
        return any(
            chunk.page_number in question.page_numbers for question in chunk.questions.questions
        )
    return bool(
        parse_jlpt_question_blocks(
            text=chunk.raw_or_text(),
            page_number=chunk.page_number,
            chunk_index=chunk.chunk_index,
        )
    )


def extract_jlpt_question_blocks(
    chunks: Sequence[SourceChunk], limit: int
) -> list[QuestionSuggestion]:
    """The questions that start in these chunks, without a language model. Chunks that do not
    carry the questions of their source are read together here."""

    if any(chunk.questions is None for chunk in chunks):
        chunks = chunks_with_questions(chunks)
    suggestions = [
        with_passage(_suggestion(block, chunk), chunk)
        for chunk in chunks
        if chunk.questions is not None
        for block in question_blocks(exam_page(chunk), chunk.questions.questions)
    ]
    return suggestions[:limit]


def _suggestion(block: ParsedQuestionBlock, chunk: SourceChunk) -> QuestionSuggestion:
    return QuestionSuggestion(
        chunk_id=chunk.id,
        question=block.stem,
        choices=block.choices,
        answer="",
        answer_key_source=AnswerKeySource.MANUAL,
        rationale="",
        citation_page=chunk.page_number,
        source_excerpt=block.source_excerpt,
        confidence=1.0,
        source_order=block.source_order,
        source_question_number=block.source_question_number,
        item_kind=block.item_kind,
        group_key=block.group_key,
        group_prompt=block.group_prompt,
        section_instruction=block.section_instruction,
    )
