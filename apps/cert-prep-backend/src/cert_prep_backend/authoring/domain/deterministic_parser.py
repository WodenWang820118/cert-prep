from __future__ import annotations

from collections.abc import Sequence

from cert_prep_backend.source_library.domain.exam_content import (
    ParsedQuestionBlock,
    question_blocks,
)
from cert_prep_backend.authoring.domain.exam_chunks import (
    chunks_with_questions,
    exam_page,
    is_exam_source_chunk,
)
from cert_prep_backend.authoring.domain.models import (
    AnswerKeySource,
    QuestionSuggestion,
    SourceChunk,
)
from cert_prep_backend.authoring.domain.order_questions import as_order_question
from cert_prep_backend.authoring.domain.page_parts import start_for_one_prompt
from cert_prep_backend.authoring.domain.question_passages import with_passage


# Of several chunks in one prompt. One that is longer is asked for alone, a page in parts.
MAX_PROMPT_SOURCE_CHARS = 3_000
MAX_PROMPT_CHUNKS = 6


def source_text_and_chunks_for_prompt(
    chunks: Sequence[SourceChunk],
) -> tuple[str, tuple[SourceChunk, ...]]:
    """Build prompt text and return only the chunks actually represented in it."""

    sections: list[str] = []
    selected_chunks: list[SourceChunk] = []
    used_chars = 0
    candidates = [chunk for chunk in chunks if is_exam_source_chunk(chunk)]
    if not candidates:
        candidates = list(chunks)

    for chunk in candidates:
        if len(sections) >= MAX_PROMPT_CHUNKS:
            break
        text = chunk.text_in_prompt()
        if not text:
            continue
        section = f"[[chunk_id:{chunk.id} {chunk.locator_label()}]]\n{start_for_one_prompt(text)}"
        if sections and used_chars + len(section) > MAX_PROMPT_SOURCE_CHARS:
            break
        sections.append(section)
        selected_chunks.append(chunk)
        used_chars += len(section)
    return "\n\n".join(sections), tuple(selected_chunks)


def fit_one_prompt(chunks: Sequence[SourceChunk]) -> bool:
    """Whether a prompt shows the whole text of these chunks, or of their parts."""

    source, shown = source_text_and_chunks_for_prompt(chunks)
    return len(shown) == len(chunks) and all(
        chunk.text_in_prompt() in source for chunk in chunks
    )


def extract_jlpt_question_blocks(
    chunks: Sequence[SourceChunk], limit: int | None = None
) -> list[QuestionSuggestion]:
    """The questions that start in these chunks, without a language model. Chunks that do not
    carry the questions of their source are read together here."""

    if any(chunk.questions is None for chunk in chunks):
        chunks = chunks_with_questions(chunks)
    suggestions = [
        as_order_question(with_passage(_suggestion(block, chunk), chunk), chunk)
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
