"""How Question Authoring writes questions: the writer for a language model, and the strategies."""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Collection, Sequence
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
from cert_prep_backend.authoring.domain.known_questions import KnownQuestions
from cert_prep_backend.authoring.domain.models import (
    QuestionGenerationResult,
    QuestionGenerationStrategy,
    QuestionSuggestion,
    SearchedPage,
    SourceChunk,
    UnavailableQuestionBlock,
)
from cert_prep_backend.authoring.domain.normalization import as_editable_question
from cert_prep_backend.authoring.domain.order_questions import is_left_to_the_learner
from cert_prep_backend.authoring.domain.page_parts import page_parts
from cert_prep_backend.authoring.domain.ports import (
    QuestionWriter,
    FastFirstQuestionWriter,
    ReasoningQuestionWriter,
)
from cert_prep_backend.authoring.domain.question import Question
from cert_prep_backend.authoring.domain.question_admission import is_printed_listening_page
from cert_prep_backend.authoring.infrastructure.cancelable_model import CancelableModel
from cert_prep_backend.authoring.infrastructure.ollama_question_writer import (
    EXAM_PAGE_SEARCH_VERSION,
    OllamaQuestionWriter,
)
from cert_prep_backend.authoring.infrastructure.page_progress import PageProgress
from cert_prep_backend.authoring.infrastructure.placeholder_question_writer import PlaceholderQuestionWriter
from cert_prep_backend.platform.errors import LanguageModelUnavailable
from cert_prep_backend.source_library.domain.exam_content import chunk_order_base
from cert_prep_contracts.llm import LLMProviderName

__all__ = [
    "ProviderQuestionWriting",
    "question_writer_for",
]


# The questions of a chunk have room for 1 000 numbers in the order of their source.
_ORDER_OF_A_PART = 100

QuestionWritingCapability = QuestionWriter | FastFirstQuestionWriter | ReasoningQuestionWriter


def question_writer_for(
    model: object,
    *,
    reading_lexicon: ReadingLexicon | None = None,
    ensure_not_canceled: Callable[[], None] | None = None,
) -> QuestionWritingCapability:
    """The writer that turns source chunks into questions with this language model.

    A model with any question-writing capability of its own is its own writer. Otherwise questions are
    written over JSON chat (Ollama); the fake provider gets placeholder questions.
    ``ensure_not_canceled`` raises before the next JSON chat of a canceled generation.
    """

    for capability in (QuestionWriter, FastFirstQuestionWriter, ReasoningQuestionWriter):
        writer = provider_capability(model, capability)
        if writer is not None:
            return writer
    json_chat = provider_capability(model, JsonChatProvider)
    if json_chat is not None:
        if ensure_not_canceled is not None:
            json_chat = CancelableModel(json_chat, ensure_not_canceled)
        return OllamaQuestionWriter(json_chat, reading_lexicon=reading_lexicon)
    if getattr(model, "provider", None) == LLMProviderName.FAKE:
        return PlaceholderQuestionWriter()
    raise LanguageModelUnavailable(
        f"The {getattr(model, 'provider', 'configured')} provider cannot write questions."
    )


def _completed_questions(
    completer: FastFirstQuestionWriter,
    candidates: Sequence[QuestionSuggestion],
    chunks: Sequence[SourceChunk],
    progress: PageProgress,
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
        progress.finish([candidate.citation_page])
        if completed is not None:
            editable = as_editable_question(completed)
            if editable.answer and editable.answer in editable.choices:
                generated.append(editable)
                continue
            failure_reason = "Capture Runtime question completion returned an incomplete answer."
        unavailable_blocks.append(_unavailable_block(candidate, failure_reason))
    return QuestionGenerationResult(suggestions=generated, unavailable_blocks=unavailable_blocks)


class _PageSearch:
    """Asks a model for the questions of chunks, one prompt after the other."""

    def __init__(
        self, extractor: ReasoningQuestionWriter, known: KnownQuestions, progress: PageProgress
    ) -> None:
        self._extractor = extractor
        self._known = known
        self._progress = progress
        self.suggestions: list[QuestionSuggestion] = []
        # The prompts whose answer had all questions, with those that were refused or left to
        # another part of the page.
        self._complete: list[tuple[Sequence[SourceChunk], Sequence[QuestionSuggestion]]] = []
        # When not one prompt was answered, that is no source without questions, but a failure.
        self.failure: LanguageModelUnavailable | None = None

    def ask(self, prompts: Sequence[Sequence[SourceChunk]], limit: int) -> None:
        """Ask until there are as many questions as the limit. The model does not know which
        questions of the chunks are known, so it is asked for as many more. A call that fails is
        left out."""

        was_answered = False
        for chunks in prompts:
            remaining = limit - len(self.suggestions)
            if remaining <= 0:
                break
            try:
                found = self._extractor.write_reasoning_questions(
                    chunks, remaining + self._known.count_in(_ids(chunks))
                )
            except LanguageModelUnavailable as exc:
                if not is_non_fatal_generation_error(exc):
                    raise
                self.failure = exc
                continue
            was_answered = True
            self._progress.finish(chunk.page_number for chunk in chunks)
            suggestions = _with_source_order(found.suggestions, chunks)
            new = self._known.take_new(map(as_editable_question, suggestions))
            self.suggestions += new[:remaining]
            if found.is_complete and len(new) <= remaining:
                self._complete.append((chunks, found.refused))
        if was_answered:
            self.failure = None

    def answered_in_full(self, prompts: Sequence[Sequence[SourceChunk]]) -> list[SourceChunk]:
        """The chunks of these prompts whose questions are all among the suggestions or known. A
        page in parts is one when each of them is."""

        still_open = Counter(chunk.id for prompt in prompts for chunk in prompt)
        still_open.subtract(
            chunk.id
            for prompt, refused in self._complete
            if all(self._known.knows(question) for question in refused)
            for chunk in prompt
        )
        chunks = {chunk.id: chunk for prompt in prompts for chunk in prompt}
        return [chunk for chunk in chunks.values() if not still_open[chunk.id]]


def _ids(chunks: Sequence[SourceChunk]) -> set[str]:
    return {chunk.id for chunk in chunks}


def _asked_together(chunks: Sequence[SourceChunk]) -> list[list[SourceChunk]]:
    """Each page of an exam alone, since it holds several questions, and as many pages of other
    material as one prompt has room for: a model finds more to ask about a longer text. A page
    that is too long for one prompt is asked for in parts. The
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
            and asked[-1][-1].part is None
            and not is_of_an_exam(chunk)
            and not is_of_an_exam(asked[-1][-1])
            and fit_one_prompt([*asked[-1], chunk])
        ):
            asked[-1].append(chunk)
        else:
            asked.extend([part] for part in page_parts(chunk))
    return [*asked, segments] if segments else asked


def _with_source_order(
    suggestions: Sequence[QuestionSuggestion], chunks: Sequence[SourceChunk]
) -> list[QuestionSuggestion]:
    # Match the deterministic parser's page/chunk order without overriding model metadata.
    bases = {
        chunk.id: chunk_order_base(chunk.page_number, chunk.chunk_index)
        + (_ORDER_OF_A_PART * chunk.part.index if chunk.part is not None else 0)
        for chunk in chunks
    }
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


class ProviderQuestionWriting:
    """Writes questions with the configured language model, through its question writer.

    ``searched_pages`` are not asked for again. ``report_progress`` gets the number of pages that
    are done and of all that the request works on (see ``PageProgress``).
    """

    def __init__(
        self,
        *,
        reading_lexicon: ReadingLexicon | None = None,
        ensure_not_canceled: Callable[[], None] | None = None,
        report_progress: Callable[[int, int], None] | None = None,
        searched_pages: Collection[SearchedPage] = (),
    ) -> None:
        self._reading_lexicon = reading_lexicon
        self._ensure_not_canceled = ensure_not_canceled
        self._report_progress = report_progress
        self._searched_pages = frozenset(searched_pages)

    def writer_for(self, model: object) -> QuestionWritingCapability:
        return question_writer_for(
            model,
            reading_lexicon=self._reading_lexicon,
            ensure_not_canceled=self._ensure_not_canceled,
        )

    def suggestions(
        self,
        model: object,
        chunks: Sequence[SourceChunk],
        limit: int,
        strategy: QuestionGenerationStrategy,
        *,
        stored: Sequence[Question] = (),
    ) -> list[QuestionSuggestion]:
        return self.generate(model, chunks, limit, strategy, stored=stored).suggestions

    def generate(
        self,
        model: object,
        chunks: Sequence[SourceChunk],
        limit: int,
        strategy: QuestionGenerationStrategy,
        *,
        stored: Sequence[Question] = (),
    ) -> QuestionGenerationResult:
        """Generate playable questions while retaining parsed blocks needing review.

        The questions the source has already are taken out before the limit counts, so a further
        request brings the next ones.

        Hybrid order per page (see docs/domain/authoring.md, "PDF 匯入的出題順序"):
        pages with complete deterministic blocks only get answers (Sudachi for gated
        reading items, otherwise the fast-first model call), and none for an order question
        left to the learner; pages without one are sent
        to model extraction (see ``_asked_together``), whose items pass the admission rules in
        ``domain/question_admission.py``. An exam page that this model answered in full before
        is left out. The background path in ``question_jobs.py`` only takes pages with a
        deterministic block, and writes the first question of each.

        A non-fatal completion failure is scoped to the parsed block that caused it.
        Runtime/provider failures that are not safe to continue still propagate so
        the host remains fail-closed and never substitutes another provider.
        """

        known = KnownQuestions(stored)
        read = extract_jlpt_question_blocks(chunks)
        if strategy == QuestionGenerationStrategy.DETERMINISTIC_ONLY:
            return QuestionGenerationResult(
                suggestions=[],
                unavailable_blocks=[
                    _unavailable_block(candidate, "Parsed block has no completed answer.")
                    for candidate in known.take_new(read, limit)
                ],
            )

        writer = self.writer_for(model)
        completer = provider_capability(writer, FastFirstQuestionWriter)
        extractor = provider_capability(writer, ReasoningQuestionWriter)
        read = [] if completer is None else read
        new = known.take_new(read, limit)
        # An order question is left to the learner, unless the source prints its answer.
        without_answer = [candidate for candidate in new if is_left_to_the_learner(candidate)]
        to_answer = [candidate for candidate in new if candidate not in without_answer]
        pages_read = {candidate.chunk_id for candidate in read}
        to_search = [] if extractor is None else self._to_search(
            model, [chunk for chunk in chunks if chunk.id not in pages_read]
        )
        progress = PageProgress(self._report_progress)
        pages_to_search = [chunk.page_number for prompt in to_search for chunk in prompt]
        answers_are_enough = len(new) >= limit
        progress.plan(
            [candidate.citation_page for candidate in to_answer]
            + ([] if answers_are_enough else pages_to_search)
        )

        result = QuestionGenerationResult(suggestions=[], unavailable_blocks=[])
        if completer is not None:
            result = _completed_questions(completer, to_answer, chunks, progress)
            result.suggestions.extend(without_answer)
        if extractor is not None:
            remaining = limit - len(result.suggestions)
            if answers_are_enough and remaining > 0:
                progress.plan(pages_to_search)
            search = _PageSearch(extractor, known, progress)
            search.ask(to_search, remaining)
            if search.failure is not None and not (result.suggestions or result.unavailable_blocks):
                raise search.failure
            result.suggestions.extend(search.suggestions)
            result.searched_pages.extend(
                self._searched_page(model, chunk)
                for chunk in search.answered_in_full(to_search)
                if is_of_an_exam(chunk)
            )
        elif not read:
            written = writer.write_questions(chunks, limit + known.count_in(_ids(chunks)))
            result.suggestions.extend(known.take_new(map(as_editable_question, written), limit))
        return result

    def _to_search(
        self, model: object, chunks: Sequence[SourceChunk]
    ) -> list[list[SourceChunk]]:
        """The prompts for these chunks without the exam pages that were searched. Those are taken
        out of the prompts, so that the pages around them are asked for as before. Of other
        material the model writes questions of its own, new ones each time."""

        return [
            prompt
            for prompt in _asked_together(chunks)
            if not is_of_an_exam(prompt[0])
            or self._searched_page(model, prompt[0]) not in self._searched_pages
        ]

    @staticmethod
    def _searched_page(model: object, chunk: SourceChunk) -> SearchedPage:
        return SearchedPage.of(chunk, str(getattr(model, "model", "")), EXAM_PAGE_SEARCH_VERSION)

    def import_suggestions(
        self, model: object, chunks: Sequence[SourceChunk], limit: int
    ) -> list[QuestionSuggestion]:
        # Questions written at import never used the reading lexicon; keep them as they were.
        return question_writer_for(model).write_questions(chunks, limit)
