from dataclasses import replace

import pytest

from cert_prep_backend.authoring.domain.deterministic_parser import extract_jlpt_question_blocks
from cert_prep_backend.authoring.domain.exam_chunks import chunks_with_exam_content
from cert_prep_backend.authoring.domain.generation import QuestionJobCanceledError
from cert_prep_backend.authoring.domain.models import (
    FoundQuestions,
    QuestionGenerationStrategy,
    QuestionSuggestion,
    SourceChunk,
)
from cert_prep_backend.authoring.infrastructure.question_writing import (
    ProviderQuestionWriting,
)
from cert_prep_backend.authoring.infrastructure.question_jobs import _generate_fast_first_questions
from cert_prep_backend.platform.errors import LanguageModelUnavailable
from cert_prep_contracts.questions import RationaleOrigin


def _page(number: int, *, parsed: bool = False) -> SourceChunk:
    # Invented source text, unrelated to private exam inputs.
    text = (
        f"Mondai 1 Choose the correct word. {number + 4} Which widget is correct? "
        "1 alpha 2 beta 3 gamma 4 delta"
        if parsed
        else f"Choose a widget from the damaged layout on page {number}."
    )
    return SourceChunk(id=f"page-{number}", page_number=number, text=text, source_excerpt=text)


def _reasoned(chunk: SourceChunk) -> QuestionSuggestion:
    return QuestionSuggestion(
        chunk_id=chunk.id,
        question=f"Reasoned widget on page {chunk.page_number}?",
        choices=["alpha", "beta"],
        answer="alpha",
        answer_key_source="ai_inferred",
        rationale="The source supports alpha.",
        citation_page=chunk.page_number,
        source_excerpt=chunk.text,
    )


class RecordingHybridProvider:
    provider = "fake"
    model = "offline"

    def __init__(
        self,
        *,
        incomplete=False,
        error=None,
        failing=("page-2",),
        duplicates=False,
        dictionary=False,
    ):
        self.fast_calls = []
        self.reasoning_calls = []
        self.incomplete = incomplete
        self.error = error
        self.failing = failing
        self.duplicates = duplicates
        self.dictionary = dictionary

    def write_fast_first_question(self, chunk, candidate):
        self.fast_calls.append(chunk.id)
        if self.incomplete:
            return None
        return replace(
            candidate,
            answer=candidate.choices[0],
            rationale="The source supports alpha.",
            rationale_origin=RationaleOrigin.DICTIONARY if self.dictionary else RationaleOrigin.MODEL,
        )

    def write_reasoning_questions(self, chunks, limit):
        self.reasoning_calls.append(([chunk.id for chunk in chunks], limit))
        if self.error and chunks[0].id in self.failing:
            raise self.error
        suggestions = [_reasoned(chunk) for chunk in chunks]
        if self.duplicates:
            suggestions = [suggestions[0], suggestions[0], replace(
                suggestions[0], question="A second distinct widget?"
            )]
        return FoundQuestions(suggestions, is_complete=True)


def _generate(provider, chunks, limit=10, stored=()):
    return ProviderQuestionWriting().generate(
        provider, chunks, limit, QuestionGenerationStrategy.HYBRID_REASONING, stored=stored
    )


def test_a_further_request_brings_the_next_parsed_questions():
    pages = [_page(number, parsed=True) for number in range(1, 6)]
    stored = []
    for expected in (["page-1", "page-2"], ["page-3", "page-4"], ["page-5"], []):
        provider = RecordingHybridProvider()
        new = _generate(provider, pages, limit=2, stored=stored).suggestions
        assert [item.chunk_id for item in new] == expected
        # A stored question costs no call.
        assert provider.fast_calls == expected
        stored += new


def test_a_further_request_brings_the_next_questions_of_a_model():
    class SeveralOnAPage(RecordingHybridProvider):
        def write_reasoning_questions(self, chunks, limit):
            super().write_reasoning_questions(chunks, limit)
            names = ("door", "lamp", "shelf")
            return FoundQuestions([
                replace(_reasoned(chunks[0]), question=f"Where is the {name}?") for name in names
            ][:limit], is_complete=len(names) < limit)

    stored = []
    calls = []
    for _ in range(4):
        provider = SeveralOnAPage()
        stored += _generate(provider, [_page(2), _page(3)], limit=2, stored=stored).suggestions
        calls.append(provider.reasoning_calls)
    assert [(item.chunk_id, item.question[13:-1]) for item in stored] == [
        ("page-2", "door"), ("page-2", "lamp"),
        ("page-2", "shelf"), ("page-3", "door"),
        ("page-3", "lamp"), ("page-3", "shelf"),
    ]
    # The model does not know the stored ones, so it is asked for as many more.
    assert calls == [
        [(["page-2"], 2)],
        [(["page-2"], 4), (["page-3"], 1)],
        [(["page-2"], 5), (["page-3"], 3)],
        [(["page-2"], 5), (["page-3"], 5)],
    ]


def test_a_stored_question_is_left_out_with_every_strategy_and_writer():
    pages = [_page(1, parsed=True), _page(2, parsed=True)]
    stored = [extract_jlpt_question_blocks(pages)[0]]
    result = ProviderQuestionWriting().generate(
        RecordingHybridProvider(), pages, 1, QuestionGenerationStrategy.DETERMINISTIC_ONLY,
        stored=stored,
    )
    assert [item.chunk_id for item in result.unavailable_blocks] == ["page-2"]

    class WholeSourceWriter:
        def write_questions(self, chunks, limit):
            return [_reasoned(chunk) for chunk in chunks][:limit]

    first = _generate(WholeSourceWriter(), pages, limit=1).suggestions
    second = _generate(WholeSourceWriter(), pages, limit=1, stored=first).suggestions
    assert [item.chunk_id for item in first + second] == ["page-1", "page-2"]


def test_mixed_pages_use_fast_first_then_reasoning_for_remaining_count():
    provider = RecordingHybridProvider(dictionary=True)
    result = _generate(provider, [_page(1, parsed=True), _page(2), _page(3)], limit=2)
    assert provider.fast_calls == ["page-1"]
    assert provider.reasoning_calls == [(["page-2"], 1)]
    assert [item.chunk_id for item in result.suggestions] == ["page-1", "page-2"]
    assert [item.rationale_origin for item in result.suggestions] == [
        RationaleOrigin.DICTIONARY,
        RationaleOrigin.MODEL,
    ]
    assert result.unavailable_blocks == []


def test_reasoning_duplicates_do_not_spend_the_next_pages_budget():
    provider = RecordingHybridProvider(duplicates=True)
    result = _generate(provider, [_page(1, parsed=True), _page(2), _page(3)], limit=4)
    assert provider.reasoning_calls == [(["page-2"], 3), (["page-3"], 1)]
    assert len(result.suggestions) == 4
    assert [item.chunk_id for item in result.suggestions] == [
        "page-1", "page-2", "page-2", "page-3"
    ]


@pytest.mark.parametrize("limit", [1, 10])
def test_all_parsed_pages_never_use_reasoning(limit):
    provider = RecordingHybridProvider()
    result = _generate(provider, [_page(1, parsed=True), _page(2, parsed=True)], limit)
    assert len(result.suggestions) == min(limit, 2)
    assert provider.reasoning_calls == []


def test_pages_without_any_parsed_question_go_to_the_model_one_by_one():
    provider = RecordingHybridProvider()
    result = _generate(provider, [_page(2), _page(3), _page(4)], limit=5)
    assert provider.fast_calls == []
    assert provider.reasoning_calls == [(["page-2"], 5), (["page-3"], 4), (["page-4"], 3)]
    assert [item.source_order for item in result.suggestions] == [20001, 30001, 40001]


def test_a_source_without_any_parsed_question_stops_at_the_limit():
    provider = RecordingHybridProvider()
    result = _generate(provider, [_page(2), _page(3), _page(4)], limit=2)
    assert provider.reasoning_calls == [(["page-2"], 2), (["page-3"], 1)]
    assert len(result.suggestions) == 2


def test_the_chunks_of_a_recording_go_to_the_model_together():
    # A segment is a sentence: alone it holds no question.
    segments = [
        replace(_page(number), id=f"time-{number}", page_number=None, chunk_index=number)
        for number in range(3)
    ]
    provider = RecordingHybridProvider()
    result = _generate(provider, segments, limit=5)
    assert provider.reasoning_calls == [(["time-0", "time-1", "time-2"], 5)]
    assert [item.chunk_id for item in result.suggestions] == ["time-0", "time-1", "time-2"]
    assert [item.citation_page for item in result.suggestions] == [None, None, None]
    assert [item.source_order for item in result.suggestions] == [1, 1002, 2003]


def _prose(number: int, length: int = 400) -> SourceChunk:
    text = ("The old mill stands by the river. " * 300)[:length]
    return SourceChunk(id=f"page-{number}", page_number=number, source_id="source", text=text)


def test_pages_of_study_material_go_to_the_model_as_many_as_one_prompt_holds():
    pages = [
        _prose(1), _prose(2), replace(_prose(3), text=" "), _prose(4), _prose(5, 2500),
        _prose(6, 9000), _page(7), _prose(8), _prose(9),
    ]
    provider = RecordingHybridProvider()
    result = _generate(provider, pages, limit=50)
    assert [pages_together for pages_together, _ in provider.reasoning_calls] == [
        ["page-1", "page-2", "page-4"], ["page-5"], ["page-6"], ["page-6"], ["page-6"], ["page-7"],
        ["page-8", "page-9"],
    ]
    orders = [item.source_order for item in result.suggestions]
    assert orders == sorted(orders)


def test_a_page_beside_an_exam_page_is_asked_for_alone():
    exam = replace(_page(4), source_id="source")
    pages = chunks_with_exam_content([_prose(1), _prose(2), _prose(3), exam, _prose(5)])
    provider = RecordingHybridProvider()
    _generate(provider, pages, limit=50)
    assert [pages_together for pages_together, _ in provider.reasoning_calls] == [
        ["page-1", "page-2"], ["page-3"], ["page-4"], ["page-5"]
    ]


def test_a_printed_listening_page_is_not_asked_for():
    # Its questions are heard, and none would be admitted.
    listening = replace(_page(3), text="聴解\n1 甲\n2 乙\n3 丙\n4 丁")
    provider = RecordingHybridProvider()
    result = _generate(provider, [_page(2), listening, _page(4)], limit=5)
    assert provider.reasoning_calls == [(["page-2"], 5), (["page-4"], 4)]
    assert len(result.suggestions) == 2


def test_a_failed_page_does_not_end_a_source_without_any_parsed_question():
    provider = RecordingHybridProvider(error=LanguageModelUnavailable("invalid JSON"))
    result = _generate(provider, [_page(2), _page(3)])
    assert [item.chunk_id for item in result.suggestions] == ["page-3"]


def test_a_source_whose_pages_all_failed_is_reported_as_failed():
    error = LanguageModelUnavailable("invalid JSON")
    provider = RecordingHybridProvider(error=error, failing=("page-2", "page-3"))
    with pytest.raises(LanguageModelUnavailable, match="invalid JSON"):
        _generate(provider, [_page(2), _page(3)])
    assert len(provider.reasoning_calls) == 2
    # Where questions were read from the source, the answers to them are the result.
    result = _generate(provider, [_page(1, parsed=True), _page(2), _page(3)])
    assert [item.chunk_id for item in result.suggestions] == ["page-1"]


def test_a_further_request_whose_pages_all_failed_is_reported_as_failed():
    pages = [_page(1, parsed=True), _page(2), _page(3)]
    stored = extract_jlpt_question_blocks(pages)
    error = LanguageModelUnavailable("invalid JSON")
    provider = RecordingHybridProvider(error=error, failing=("page-2", "page-3"))
    with pytest.raises(LanguageModelUnavailable, match="invalid JSON"):
        _generate(provider, pages, stored=stored)
    # A page that was answered shows that there is nothing more.
    provider = RecordingHybridProvider(error=error)
    result = _generate(provider, pages, stored=[*stored, _reasoned(pages[2])])
    assert result.suggestions == []


def test_non_fatal_reasoning_failure_keeps_fast_first_and_other_pages():
    provider = RecordingHybridProvider(error=LanguageModelUnavailable("invalid JSON"))
    result = _generate(provider, [_page(1, parsed=True), _page(2), _page(3)])
    assert [item.chunk_id for item in result.suggestions] == ["page-1", "page-3"]
    assert provider.reasoning_calls == [(["page-2"], 9), (["page-3"], 9)]


def test_a_repeat_limit_abort_skips_only_that_page():
    provider = RecordingHybridProvider(error=LanguageModelUnavailable(
        "Ollama unavailable for configured model lfm3:1.7b: "
        "prediction aborted, token repeat limit reached (status code: 500)"
    ))
    result = _generate(provider, [_page(1, parsed=True), _page(2), _page(3)])
    assert [item.chunk_id for item in result.suggestions] == ["page-1", "page-3"]
    assert provider.reasoning_calls == [(["page-2"], 9), (["page-3"], 9)]


@pytest.mark.parametrize("error", [
    LanguageModelUnavailable("model missing"),
    QuestionJobCanceledError("Question generation was canceled."),
])
@pytest.mark.parametrize("parsed", [True, False])
def test_fatal_reasoning_errors_and_cancellation_propagate(error, parsed):
    provider = RecordingHybridProvider(error=error)
    with pytest.raises(type(error), match=str(error)):
        _generate(provider, [*([_page(1, parsed=True)] if parsed else []), _page(2), _page(3)])
    assert provider.reasoning_calls == [(["page-2"], 9 if parsed else 10)]


def test_unavailable_parsed_blocks_stay_reported_and_never_go_to_reasoning():
    provider = RecordingHybridProvider(incomplete=True)
    result = _generate(provider, [_page(1, parsed=True), _page(2), _page(3, parsed=True)])
    assert [item.chunk_id for item in result.suggestions] == ["page-2"]
    assert provider.reasoning_calls == [(["page-2"], 10)]
    assert [item.chunk_id for item in result.unavailable_blocks] == ["page-1", "page-3"]
    assert all("no playable answer" in item.reason for item in result.unavailable_blocks)


def test_parsed_pages_beyond_the_parser_limit_are_not_reasoned():
    provider = RecordingHybridProvider(incomplete=True)
    result = _generate(provider, [_page(1, parsed=True), _page(2, parsed=True), _page(3)], 1)
    assert provider.fast_calls == ["page-1"]
    assert provider.reasoning_calls == [(["page-3"], 1)]
    assert len(result.unavailable_blocks) == 1


def test_completed_continuation_beyond_parser_limit_is_not_reasoned_again():
    provider = RecordingHybridProvider(incomplete=True)
    pages = [
        _page(1, parsed=True),
        SourceChunk(id="page-2", page_number=2, chunk_index=1, source_id="document",
                    text="8 Which shape fits?\n1 alpha\n2 beta"),
        SourceChunk(id="page-3", page_number=3, chunk_index=2, source_id="document",
                    text="3 gamma\n4 delta"),
    ]
    assert [item.chunk_id for item in extract_jlpt_question_blocks(pages, 10)] == [
        "page-1", "page-2"
    ]
    _generate(provider, pages, 1)
    assert provider.reasoning_calls == [(["page-3"], 1)]


def test_without_fast_first_capability_every_page_goes_to_the_model():
    class ReasoningOnly:
        def __init__(self):
            self.calls = []

        def write_reasoning_questions(self, chunks, limit):
            self.calls.append(([chunk.id for chunk in chunks], limit))
            return FoundQuestions([_reasoned(chunks[-1])], is_complete=True)

    provider = ReasoningOnly()
    result = _generate(provider, [_page(1, parsed=True), _page(2)], 2)
    assert provider.calls == [(["page-1"], 2), (["page-2"], 1)]
    assert len(result.suggestions) == 2


def test_fast_first_only_provider_does_not_attempt_a_fallback():
    class FastFirstOnly:
        write_fast_first_question = RecordingHybridProvider.write_fast_first_question

        def __init__(self):
            self.fast_calls = []
            self.incomplete = False
            self.dictionary = False

    result = _generate(FastFirstOnly(), [_page(1, parsed=True), _page(2)])
    assert [item.chunk_id for item in result.suggestions] == ["page-1"]


def test_deterministic_only_does_not_call_either_provider_capability():
    provider = RecordingHybridProvider()
    pages = [_page(1, parsed=True), _page(2)]
    assert len(extract_jlpt_question_blocks(pages, 10)) == 1
    result = ProviderQuestionWriting().generate(
        provider, pages, 10, QuestionGenerationStrategy.DETERMINISTIC_ONLY
    )
    assert result.suggestions == []
    assert len(result.unavailable_blocks) == 1
    assert provider.fast_calls == provider.reasoning_calls == []


def test_several_reasoning_questions_keep_their_order_within_the_chunk():
    provider = RecordingHybridProvider(duplicates=True)
    result = _generate(provider, [_page(1, parsed=True), replace(_page(2), chunk_index=2)])
    assert [item.source_order for item in result.suggestions] == [10001, 22001, 22003]
    assert [item.question for item in result.suggestions[1:]] == [
        "Reasoned widget on page 2?", "A second distinct widget?"
    ]


@pytest.mark.parametrize("background", [False, True])
@pytest.mark.parametrize("source_order", [None, 0, 20077])
def test_reasoning_source_order_is_defaulted_only_when_absent(background, source_order):
    class OrderedReasoningProvider(RecordingHybridProvider):
        def write_reasoning_questions(self, chunks, limit, **kwargs):
            suggestion = replace(_reasoned(chunks[0]), source_order=source_order)
            return FoundQuestions([suggestion], is_complete=True)

    chunk = replace(_page(2), chunk_index=2)
    provider = OrderedReasoningProvider()
    if background:
        suggestions = _generate_fast_first_questions(
            provider, chunk, 1, QuestionGenerationStrategy.HYBRID_REASONING,
            writing=ProviderQuestionWriting(),
        )
    else:
        suggestions = _generate(provider, [_page(1, parsed=True), chunk]).suggestions[1:]
    assert suggestions[0].source_order == (22001 if source_order is None else source_order)
