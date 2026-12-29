"""How Question Authoring writes questions: the writer for a language model, and the strategies."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from cert_prep_backend.authoring.application.ports import ReadingLexicon

from cert_prep_backend.ai_providers.domain.generation_errors import (
    is_non_fatal_generation_error,
)
from cert_prep_backend.ai_providers.domain.provider import (
    JsonChatProvider,
    provider_capability,
)
from cert_prep_backend.authoring.domain.deterministic_parser import (
    extract_jlpt_question_blocks,
    fit_one_prompt,
)
from cert_prep_backend.authoring.domain.exam_chunks import is_of_an_exam
from cert_prep_backend.authoring.domain.models import (
    QuestionGenerationResult,
    QuestionGenerationStrategy,
    QuestionSuggestion,
    SourceChunk,
    UnavailableQuestionBlock,
)
from cert_prep_backend.authoring.domain.normalization import (
    as_editable_question,
    dedupe_suggestions,
)
from cert_prep_backend.authoring.domain.ports import (
    QuestionWriter,
    FastFirstQuestionWriter,
    ReasoningQuestionWriter,
)
from cert_prep_backend.authoring.domain.question_admission import is_printed_listening_page
from cert_prep_backend.authoring.infrastructure.ollama_question_writer import OllamaQuestionWriter
from cert_prep_backend.authoring.infrastructure.placeholder_question_writer import PlaceholderQuestionWriter
from cert_prep_backend.platform.errors import LanguageModelUnavailable
from cert_prep_backend.source_library.domain.exam_content import chunk_order_base
from cert_prep_contracts.llm import LLMProviderName

__all__ = [
    "ProviderQuestionWriting",
    "question_writer_for",
    "write_questions_for_strategy",
    "write_questions_with_annotations_for_strategy",
]


QuestionWritingCapability = QuestionWriter | FastFirstQuestionWriter | ReasoningQuestionWriter


def question_writer_for(
    model: object, *, reading_lexicon: ReadingLexicon | None = None
) -> QuestionWritingCapability:
    """The writer that turns source chunks into questions with this language model.

    A model with any question-writing capability of its own is its own writer. Otherwise questions are
    written over JSON chat (Ollama); the fake provider gets placeholder questions.
    """

    for capability in (QuestionWriter, FastFirstQuestionWriter, ReasoningQuestionWriter):
        writer = provider_capability(model, capability)
        if writer is not None:
            return writer
    json_chat = provider_capability(model, JsonChatProvider)
    if json_chat is not None:
        return OllamaQuestionWriter(json_chat, reading_lexicon=reading_lexicon)
    if getattr(model, "provider", None) == LLMProviderName.FAKE:
        return PlaceholderQuestionWriter()
    raise LanguageModelUnavailable(
        f"The {getattr(model, 'provider', 'configured')} provider cannot write questions."
    )


def write_questions_for_strategy(
    provider,
    chunks: Sequence[SourceChunk],
    limit: int,
    strategy: QuestionGenerationStrategy,
    *,
    reading_lexicon: ReadingLexicon | None = None,
) -> list[QuestionSuggestion]:
    """Generate immediately playable question suggestions for a source."""

    return write_questions_with_annotations_for_strategy(
        provider,
        chunks,
        limit,
        strategy,
        reading_lexicon=reading_lexicon,
    ).suggestions


def write_questions_with_annotations_for_strategy(
    provider,
    chunks: Sequence[SourceChunk],
    limit: int,
    strategy: QuestionGenerationStrategy,
    *,
    reading_lexicon: ReadingLexicon | None = None,
) -> QuestionGenerationResult:
    """Generate playable questions while retaining parsed blocks needing review.

    Hybrid order per page (see docs/domain/authoring.md, "PDF 匯入的出題順序"):
    pages with complete deterministic blocks only get answers (Sudachi for gated
    reading items, otherwise the fast-first model call); pages without one are sent
    to model extraction (see ``_asked_together``), whose items pass the admission rules in
    ``domain/question_admission.py``. The background path in ``question_jobs.py`` only
    takes pages with a deterministic block, and writes the first question of each.

    A non-fatal completion failure is scoped to the parsed block that caused it.
    Runtime/provider failures that are not safe to continue still propagate so
    the host remains fail-closed and never substitutes another provider.
    """

    deterministic = extract_jlpt_question_blocks(chunks, limit)
    if strategy == QuestionGenerationStrategy.DETERMINISTIC_ONLY:
        playable = _playable_suggestions(deterministic, limit)
        playable_ids = {id(suggestion) for suggestion in playable}
        return QuestionGenerationResult(
            suggestions=playable,
            unavailable_blocks=[
                _unavailable_block(candidate, "Parsed block has no completed answer.")
                for candidate in deterministic
                if id(candidate) not in playable_ids
            ],
        )

    writer = question_writer_for(provider, reading_lexicon=reading_lexicon)
    completer = provider_capability(writer, FastFirstQuestionWriter)
    extractor = provider_capability(writer, ReasoningQuestionWriter)
    read = [] if completer is None else extract_jlpt_question_blocks(chunks)
    result = QuestionGenerationResult(suggestions=[], unavailable_blocks=[])
    if completer is not None:
        result = _completed_questions(completer, read[:limit], chunks)
    if extractor is not None:
        pages_read = {candidate.chunk_id for candidate in read}
        extracted = _extracted_questions(
            extractor,
            [chunk for chunk in chunks if chunk.id not in pages_read],
            limit - len(result.suggestions),
            can_all_fail=bool(read),
        )
        result.suggestions.extend(extracted)
    elif not read:
        written = writer.write_questions(chunks, limit)
        result.suggestions.extend(
            dedupe_suggestions([as_editable_question(item) for item in written], limit)
        )
    return result


def _completed_questions(
    completer: FastFirstQuestionWriter,
    candidates: Sequence[QuestionSuggestion],
    chunks: Sequence[SourceChunk],
) -> QuestionGenerationResult:
    """The questions read from the source with an answer, and those that got none."""

    chunks_by_id = {chunk.id: chunk for chunk in chunks}
    generated: list[QuestionSuggestion] = []
    unavailable_blocks: list[UnavailableQuestionBlock] = []
    for candidate in candidates:
        try:
            completed = completer.write_fast_first_question(
                chunks_by_id[candidate.chunk_id], candidate
            )
        except LanguageModelUnavailable as exc:
            if not is_non_fatal_generation_error(exc):
                raise
            completed = None
            failure_reason = str(exc)
        else:
            failure_reason = "Capture Runtime question completion returned no playable answer."
        if completed is not None:
            editable = as_editable_question(completed)
            if _playable_suggestions([editable], 1):
                generated.append(editable)
                continue
            failure_reason = "Capture Runtime question completion returned an incomplete answer."
        unavailable_blocks.append(_unavailable_block(candidate, failure_reason))
    return QuestionGenerationResult(suggestions=generated, unavailable_blocks=unavailable_blocks)


def _extracted_questions(
    extractor: ReasoningQuestionWriter,
    chunks: Sequence[SourceChunk],
    limit: int,
    *,
    can_all_fail: bool,
) -> list[QuestionSuggestion]:
    """The questions a model finds in these chunks, asked for one prompt after the other. A call
    that fails is left out. When not one was answered, that is no source without questions, but
    a failure."""

    generated: list[QuestionSuggestion] = []
    failure: LanguageModelUnavailable | None = None
    was_answered = False
    for together in _asked_together(chunks):
        remaining = limit - len(generated)
        if remaining <= 0:
            break
        try:
            suggestions = extractor.write_reasoning_questions(together, remaining)
        except LanguageModelUnavailable as exc:
            if not is_non_fatal_generation_error(exc):
                raise
            failure = exc
            continue
        was_answered = True
        suggestions = _with_source_order(suggestions, together)
        generated = dedupe_suggestions(
            [*generated, *(as_editable_question(item) for item in suggestions)], limit
        )
    if failure is not None and not was_answered and not can_all_fail:
        raise failure
    return generated


def _asked_together(chunks: Sequence[SourceChunk]) -> list[list[SourceChunk]]:
    """Each page of an exam alone, since it holds several questions, and as many pages of other
    material as one prompt has room for: a model finds more to ask about a longer text. The
    segments of a recording go together: one holds a sentence. No question of a printed listening
    page is admitted, so it is not asked for."""

    asked: list[list[SourceChunk]] = []
    segments: list[SourceChunk] = []
    for chunk in chunks:
        if not chunk.raw_or_text().strip():
            continue
        if chunk.page_number is None:
            segments.append(chunk)
        elif is_printed_listening_page(chunk.raw_or_text()):
            continue
        elif (
            asked
            and not is_of_an_exam(chunk)
            and not is_of_an_exam(asked[-1][-1])
            and fit_one_prompt([*asked[-1], chunk])
        ):
            asked[-1].append(chunk)
        else:
            asked.append([chunk])
    return [*asked, segments] if segments else asked


def _with_source_order(
    suggestions: Sequence[QuestionSuggestion], chunks: Sequence[SourceChunk]
) -> list[QuestionSuggestion]:
    # Match the deterministic parser's page/chunk order without overriding model metadata.
    bases = {chunk.id: chunk_order_base(chunk.page_number, chunk.chunk_index) for chunk in chunks}
    return [
        replace(suggestion, source_order=bases[suggestion.chunk_id] + index)
        if suggestion.source_order is None
        else suggestion
        for index, suggestion in enumerate(suggestions, start=1)
    ]


def _unavailable_block(candidate: QuestionSuggestion, reason: str) -> UnavailableQuestionBlock:
    return UnavailableQuestionBlock(
        chunk_id=candidate.chunk_id,
        citation_page=candidate.citation_page,
        source_excerpt=candidate.source_excerpt,
        source_order=candidate.source_order,
        source_question_number=candidate.source_question_number,
        reason=reason or "Capture Runtime could not complete this parsed block.",
    )


def _playable_suggestions(
    suggestions: Sequence[QuestionSuggestion], limit: int
) -> list[QuestionSuggestion]:
    return [
        suggestion
        for suggestion in suggestions
        if suggestion.answer and suggestion.answer in suggestion.choices
    ][:limit]


class ProviderQuestionWriting:
    """Writes questions with the configured language model, through its question writer."""

    def __init__(self, *, reading_lexicon: ReadingLexicon | None = None) -> None:
        self._reading_lexicon = reading_lexicon

    def suggestions(
        self,
        model: object,
        chunks: Sequence[SourceChunk],
        limit: int,
        strategy: QuestionGenerationStrategy,
    ) -> list[QuestionSuggestion]:
        return write_questions_for_strategy(
            model, chunks, limit, strategy, reading_lexicon=self._reading_lexicon
        )

    def import_suggestions(
        self, model: object, chunks: Sequence[SourceChunk], limit: int
    ) -> list[QuestionSuggestion]:
        # Questions written at import never used the reading lexicon; keep them as they were.
        return question_writer_for(model).write_questions(chunks, limit)
