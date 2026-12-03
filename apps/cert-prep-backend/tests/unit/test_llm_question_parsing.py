from dataclasses import replace

import pytest

from cert_prep_backend.platform.errors import LanguageModelUnavailable
from cert_prep_backend.authoring.domain.models import (
    QuestionGenerationStrategy,
    QuestionSuggestion,
    SourceChunk,
    to_source_chunk,
)
from cert_prep_backend.source_library.domain.source import SourceChunk as StoredSourceChunk
from cert_prep_backend.authoring.domain.deterministic_parser import (
    MAX_PROMPT_SOURCE_CHARS,
    extract_jlpt_question_blocks,
    source_text_and_chunks_for_prompt,
)
from cert_prep_backend.authoring.infrastructure.question_writing import (
    write_questions_for_strategy,
    write_questions_with_annotations_for_strategy,
)
from cert_prep_backend.authoring.infrastructure.reasoning_parser import json_payload
from reasoning_test_support import question_suggestion_from_item



def test_audio_question_source_uses_edited_text_while_pdf_keeps_raw_text() -> None:
    chunk = StoredSourceChunk(
        id="chunk",
        source_id="document",
        page_number=None,
        chunk_index=0,
        text="編集後の日本語",
        raw_text="Whisper の最初の日本語",
        line_start=1,
        line_end=1,
        line_count=1,
        source_excerpt="編集後の日本語",
        extraction_method="none",
        content_profile="study_material",
        created_at="2026-10-27T00:00:00+00:00",
        locator_kind="time",
    )

    assert to_source_chunk(chunk).raw_or_text() == "編集後の日本語"
    page_chunk = replace(chunk, locator_kind="page", page_number=1)
    assert to_source_chunk(page_chunk).raw_or_text() == "Whisper の最初の日本語"


def test_question_parser_rejects_cover_and_instruction_text_as_questions() -> None:
    rejected_texts = [
        "This test paper has multiple versions with the same question content.",
        "General instructions: do not open this booklet until you are told to start.",
    ]

    for rejected_text in rejected_texts:
        _assert_rejected_as_non_question_item(rejected_text)

def test_question_parser_accepts_jlpt_like_choice_item() -> None:
    chunk = SourceChunk(
        id="chunk-2",
        page_number=3,
        text=("Mondai 1 Choose the correct reading. 1 seikai 2 gotou 3 betsu 4 hoka"),
        source_excerpt="Mondai 1 Choose the correct reading.",
    )

    suggestion = question_suggestion_from_item(
        {
            "chunk_id": "chunk-2",
            "citation_page": 3,
            "question": "Mondai 1 Choose the correct reading.",
            "choices": ["1 seikai", "2 gotou", "3 betsu", "4 hoka"],
            "answer": "1",
            "answer_key_source": "ai_inferred",
            "rationale": "Choice 1 matches the inferred reading.",
            "source_excerpt": "Mondai 1 Choose the correct reading.",
            "confidence": 0.82,
        },
        {3: chunk},
        {"chunk-2": chunk},
    )

    assert suggestion is not None
    assert suggestion.answer == "1 seikai"
    assert suggestion.citation_page == 3
    assert suggestion.confidence == 0.82


def test_question_parser_accepts_exact_choice_text_without_its_visible_marker() -> None:
    chunk = SourceChunk(
        id="chunk-2",
        page_number=3,
        text="Question 1 Choose the reading. 1 surudoi 2 nibui 3 arai 4 ayaui",
        source_excerpt="Question 1 Choose the reading.",
    )

    suggestion = question_suggestion_from_item(
        {
            "chunk_id": "chunk-2",
            "citation_page": 3,
            "question": "Question 1 Choose the reading.",
            "choices": ["1 surudoi", "2 nibui", "3 arai", "4 ayaui"],
            "answer": "nibui",
            "answer_key_source": "ai_inferred",
            "rationale": "The visible choices contain nibui.",
            "source_excerpt": "Question 1 Choose the reading.",
            "confidence": 0.82,
        },
        {3: chunk},
        {"chunk-2": chunk},
    )

    assert suggestion is not None
    assert suggestion.answer == "2 nibui"


def test_question_parser_rejects_ambiguous_unmarked_choice_text() -> None:
    chunk = SourceChunk(
        id="chunk-2",
        page_number=3,
        text="Question 1 Choose the word. 1 same 2 same",
        source_excerpt="Question 1 Choose the word.",
    )

    suggestion = question_suggestion_from_item(
        {
            "chunk_id": "chunk-2",
            "citation_page": 3,
            "question": "Question 1 Choose the word.",
            "choices": ["1 same", "2 same"],
            "answer": "same",
            "answer_key_source": "ai_inferred",
            "rationale": "The answer is ambiguous.",
            "source_excerpt": "Question 1 Choose the word.",
            "confidence": 0.5,
        },
        {3: chunk},
        {"chunk-2": chunk},
    )

    assert suggestion is None


def test_question_parser_rejects_answer_with_a_conflicting_visible_marker() -> None:
    chunk = SourceChunk(
        id="chunk-2",
        page_number=3,
        text="Question 1 Choose the word. 1 foo 2 bar",
        source_excerpt="Question 1 Choose the word.",
    )

    suggestion = question_suggestion_from_item(
        {
            "chunk_id": "chunk-2",
            "citation_page": 3,
            "question": "Question 1 Choose the word.",
            "choices": ["1 foo", "2 bar"],
            "answer": "1 bar",
            "answer_key_source": "ai_inferred",
            "rationale": "The answer marker conflicts with its text.",
            "source_excerpt": "Question 1 Choose the word.",
            "confidence": 0.5,
        },
        {3: chunk},
        {"chunk-2": chunk},
    )

    assert suggestion is None


def test_question_parser_aligns_whitespace_only_excerpt_to_original_source() -> None:
    grounded_excerpt = "1余暇の楽しみ方はいろいろある。\n1 ようか\n2 よか"
    chunk = SourceChunk(
        id="chunk-2",
        page_number=3,
        text="問題1 余暇の楽しみ方はいろいろある。 1 ようか 2 よか 問題2",
        raw_text=f"問題1\n{grounded_excerpt}\n問題2",
        source_excerpt=grounded_excerpt,
    )

    suggestion = question_suggestion_from_item(
        {
            "chunk_id": "chunk-2",
            "citation_page": 3,
            "question": "余暇の楽しみ方はいろいろある。",
            "choices": ["1 ようか", "2 よか"],
            "answer": "1",
            "answer_key_source": "ai_inferred",
            "rationale": "Choice 1 is the correct reading.",
            "source_excerpt": "1\u00a0余暇の楽しみ方はいろいろある。\u30001 ようか\t2 よか",
            "confidence": 0.82,
        },
        {3: chunk},
        {"chunk-2": chunk},
    )

    assert suggestion is not None
    assert suggestion.source_excerpt == grounded_excerpt


@pytest.mark.parametrize(
    "source_excerpt",
    [
        pytest.param(
            "1 余暇の楽しみ方はいろいろある。 1 ようか 2 よが",
            id="character-drift",
        ),
        pytest.param(
            "1 余暇の楽しみ方はいろいろある！ 1 ようか 2 よか",
            id="punctuation-drift",
        ),
        pytest.param(
            "1\u200b余暇の楽しみ方はいろいろある。 1 ようか 2 よか",
            id="zero-width-space-is-not-whitespace",
        ),
        pytest.param("\u00a0\t\u3000", id="whitespace-only"),
    ],
)
def test_question_parser_rejects_non_whitespace_or_unsafe_excerpt_drift(
    source_excerpt: str,
) -> None:
    grounded_excerpt = "1余暇の楽しみ方はいろいろある。\n1 ようか\n2 よか"
    chunk = SourceChunk(
        id="chunk-2",
        page_number=3,
        text=f"問題1\n{grounded_excerpt}\n問題2",
        source_excerpt=grounded_excerpt,
    )

    suggestion = question_suggestion_from_item(
        {
            "chunk_id": "chunk-2",
            "citation_page": 3,
            "question": "余暇の楽しみ方はいろいろある。",
            "choices": ["1 ようか", "2 よか"],
            "answer": "1",
            "answer_key_source": "ai_inferred",
            "rationale": "Choice 1 is the correct reading.",
            "source_excerpt": source_excerpt,
            "confidence": 0.82,
        },
        {3: chunk},
        {"chunk-2": chunk},
    )

    assert suggestion is None


def test_question_parser_rejects_invalid_json_and_grounding_mismatches() -> None:
    chunk = SourceChunk(
        id="chunk-2",
        page_number=3,
        text="Mondai 1 Choose the correct reading. 1 seikai 2 gotou 3 betsu 4 hoka",
        source_excerpt="Mondai 1 Choose the correct reading.",
    )
    valid_item = {
        "chunk_id": "chunk-2",
        "citation_page": 3,
        "question": "Mondai 1 Choose the correct reading.",
        "choices": ["1 seikai", "2 gotou", "3 betsu", "4 hoka"],
        "answer": "1",
        "answer_key_source": "ai_inferred",
        "rationale": "Choice 1 matches the inferred reading.",
        "source_excerpt": "Mondai 1 Choose the correct reading.",
        "confidence": 0.82,
    }

    with pytest.raises(LanguageModelUnavailable, match="invalid JSON"):
        json_payload("not-json")
    assert (
        question_suggestion_from_item(
            valid_item | {"citation_page": 99},
            {3: chunk},
            {"chunk-2": chunk},
        )
        is None
    )
    assert (
        question_suggestion_from_item(
            valid_item | {"source_excerpt": "not in source"},
            {3: chunk},
            {"chunk-2": chunk},
        )
        is None
    )
    assert (
        question_suggestion_from_item(
            valid_item | {"answer": "missing choice"},
            {3: chunk},
            {"chunk-2": chunk},
        )
        is None
    )

def test_write_questions_for_strategy_uses_reasoning_provider_protocol() -> None:
    class CustomReasoningProvider:
        provider = "custom-reasoning"
        model = "custom-model"

        def write_questions(self, _chunks, _limit):
            raise AssertionError("reasoning-capable providers should use reasoning questions")

        def write_reasoning_questions(self, chunks, limit, **_kwargs):
            chunk = chunks[0]
            return [
                QuestionSuggestion(
                    chunk_id=chunk.id,
                    question="JLPT question: choose the correct word.",
                    choices=["A correct", "B wrong"],
                    answer="A correct",
                    answer_key_source="ai_inferred",
                    rationale="The visible source supports A.",
                    citation_page=chunk.page_number,
                    source_excerpt="JLPT question: choose the correct word.",
                )
            ][:limit]

    chunk = SourceChunk(
        id="chunk-1",
        page_number=1,
        text="JLPT question: choose the correct word. A correct B wrong",
        source_excerpt="JLPT question: choose the correct word.",
    )

    suggestions = write_questions_for_strategy(
        CustomReasoningProvider(),
        [chunk],
        1,
        QuestionGenerationStrategy.HYBRID_REASONING,
    )

    assert [suggestion.answer for suggestion in suggestions] == ["A correct"]


def test_hybrid_generation_completes_visible_jlpt_items_with_fast_first_provider() -> None:
    class CustomFastFirstProvider:
        provider = "custom-fast-first"
        model = "custom-model"

        def write_questions(self, _chunks, _limit):
            raise AssertionError("visible JLPT items should use fast-first completion")

        def write_fast_first_question(self, _source_chunk, candidate, **_kwargs):
            return QuestionSuggestion(
                chunk_id=candidate.chunk_id,
                question=candidate.question,
                choices=candidate.choices,
                answer=candidate.choices[0],
                answer_key_source="ai_inferred",
                rationale="The visible stem and choices support the first answer.",
                citation_page=candidate.citation_page,
                source_excerpt=candidate.source_excerpt,
                confidence=0.9,
                source_order=candidate.source_order,
                source_question_number=candidate.source_question_number,
                item_kind=candidate.item_kind,
            )

    chunk = SourceChunk(
        id="page-2",
        page_number=2,
        text=(
            "問題1 の言葉の読み方として最もよいものを、1・2・3・4から一つ選びなさい。\n"
            "1\n余暇の楽しみ方は いろいろある。\n"
            "1 ようか\n2 よか\n3 よが\n4 ようが"
        ),
        source_excerpt="余暇の楽しみ方は いろいろある。",
    )

    suggestions = write_questions_for_strategy(
        CustomFastFirstProvider(),
        [chunk],
        1,
        QuestionGenerationStrategy.HYBRID_REASONING,
    )

    assert len(suggestions) == 1
    assert suggestions[0].question == "余暇の楽しみ方は いろいろある。"
    assert suggestions[0].answer == "1 ようか"
    assert suggestions[0].rationale


def test_hybrid_generation_marks_a_parsed_item_for_review_when_it_cannot_be_completed() -> None:
    class IncompleteFastFirstProvider:
        provider = "capture-runtime-question-completion"
        model = "qwen3.5:4b"

        def write_fast_first_question(self, _source_chunk, _candidate, **_kwargs):
            return None

        def write_reasoning_questions(self, _chunks, _limit, **_kwargs):
            raise AssertionError("parsed items must not be replaced by a broad reasoning prompt")

    chunk = SourceChunk(
        id="page-2",
        page_number=2,
        text=(
            "Mondai 1 Choose the correct reading. 1 Which word is correct? "
            "1 seikai 2 gotou 3 betsu 4 hoka"
        ),
        source_excerpt="Mondai 1 Choose the correct reading.",
    )

    result = write_questions_with_annotations_for_strategy(
        IncompleteFastFirstProvider(),
        [chunk],
        2,
        QuestionGenerationStrategy.HYBRID_REASONING,
    )

    assert result.suggestions == []
    assert len(result.unavailable_blocks) == 1
    assert result.unavailable_blocks[0].status == "needs_review"
    assert result.unavailable_blocks[0].source_question_number == "1"
    assert result.unavailable_blocks[0].citation_page == 2
    assert result.unavailable_blocks[0].source_excerpt
    assert "Which word is correct?" in result.unavailable_blocks[0].source_excerpt
    assert "no playable answer" in result.unavailable_blocks[0].reason

def test_ollama_prompt_source_skips_notice_pages_and_stays_bounded() -> None:
    notice = SourceChunk(
        id="cover",
        page_number=1,
        text=(
            "This test paper has multiple versions. The questions are the same, "
            "but the fonts and layouts differ."
        ),
        source_excerpt="This test paper has multiple versions.",
    )
    first_exam_page = SourceChunk(
        id="page-2",
        page_number=2,
        text=(
            "問題1 の言葉の読み方として最もよいのを、1・2・3・4から"
            "一つ選びなさい。 1 余暇の楽しみ方はいろいろある。"
            " 1 ようか 2 よか 3 よが 4 ようが"
        ),
        source_excerpt="問題1 の言葉の読み方として最もよいのを選びなさい。",
    )
    long_exam_page = SourceChunk(
        id="page-3",
        page_number=3,
        text="問題2 " + ("日本語の設問 " * 2000),
        source_excerpt="問題2",
    )

    source, _ = source_text_and_chunks_for_prompt(
        [notice, first_exam_page, long_exam_page], limit=3
    )

    assert "chunk_id:cover" not in source
    assert "chunk_id:page-2" in source
    assert "余暇" in source
    assert len(source) <= MAX_PROMPT_SOURCE_CHARS

def test_jlpt_question_blocks_extract_as_unanswered_candidates_without_ai() -> None:
    chunk = SourceChunk(
        id="page-2",
        page_number=2,
        text=(
            "問題1 の言葉の読み方として最もよいのを、1・2・3・4から"
            "一つ選びなさい。 1 余暇の楽しみ方はいろいろある。 "
            "1 ようか 2 よか 3 よが 4 ようが "
            "2 その動物は動きが鈍い。 1 するどい 2 にぶい 3 あらい 4 あやうい"
        ),
        source_excerpt="問題1 の言葉の読み方として最もよいのを選びなさい。",
    )

    suggestions = extract_jlpt_question_blocks([chunk], limit=2)

    assert len(suggestions) == 2
    assert suggestions[0].question == "余暇の楽しみ方はいろいろある。"
    assert suggestions[0].choices == ("1 ようか", "2 よか", "3 よが", "4 ようが")
    assert suggestions[0].answer == ""
    assert suggestions[0].answer_key_source.value == "manual"
    assert suggestions[0].citation_page == 2
    assert suggestions[0].confidence == 1.0
    assert suggestions[0].source_order == 20001
    assert suggestions[0].source_question_number == "1"
    assert suggestions[0].item_kind.value == "vocabulary_single"
    assert suggestions[0].group_key is None

def _assert_rejected_as_non_question_item(rejected_text: str) -> None:
    chunk = SourceChunk(
        id="chunk-1",
        page_number=1,
        text=f"2025 JLPT N1 notice. {rejected_text}",
        source_excerpt=rejected_text,
    )

    suggestion = question_suggestion_from_item(
        {
            "citation_page": 1,
            "question": rejected_text,
            "choices": [
                f"A. {rejected_text}",
                "B. The content is unchanged, but fonts and layout may differ.",
            ],
            "answer": "B",
            "answer_key_source": "ai_inferred",
            "rationale": "The notice says the content is the same.",
            "source_excerpt": rejected_text,
            "confidence": 0.7,
        },
        {1: chunk},
        {"chunk-1": chunk},
    )

    assert suggestion is None


@pytest.mark.parametrize("claimed_page", [None, 0, 4])
def test_question_parser_finds_a_time_chunk_by_id_and_cites_no_page(
    claimed_page: int | None,
) -> None:
    # A time chunk has no page: whatever page the model writes for it claims nothing, and
    # the question cites none. Without a chunk id a page cannot find a time chunk.
    chunk = SourceChunk(
        id="talk-1",
        page_number=None,
        text="Mondai 1 Choose the correct reading. 1 seikai 2 gotou 3 betsu 4 hoka",
        source_excerpt="Mondai 1 Choose the correct reading.",
        locator_kind="time",
        start_ms=0,
        end_ms=3000,
    )
    item = {
        "chunk_id": "talk-1",
        "citation_page": claimed_page,
        "question": "Mondai 1 Choose the correct reading.",
        "choices": ["1 seikai", "2 gotou", "3 betsu", "4 hoka"],
        "answer": "1",
        "answer_key_source": "ai_inferred",
        "rationale": "Choice 1 matches the inferred reading.",
        "source_excerpt": "Mondai 1 Choose the correct reading.",
        "confidence": 0.82,
    }

    suggestion = question_suggestion_from_item(item, {}, {"talk-1": chunk})

    assert suggestion is not None
    assert suggestion.chunk_id == "talk-1"
    assert suggestion.citation_page is None
    assert question_suggestion_from_item(item | {"chunk_id": ""}, {}, {"talk-1": chunk}) is None
