from __future__ import annotations

from dataclasses import replace

import pytest

from cert_prep_backend.authoring.domain.models import QuestionSuggestion
from cert_prep_backend.authoring.infrastructure.ollama_question_writer import (
    _reasoning_system_prompt,
    _reasoning_user_prompt,
    _supplemental_reasoning_user_prompt,
)
from cert_prep_backend.authoring.infrastructure.response_parsing import (
    MAX_PROMPT_PASSAGE_CHARS,
    RATIONALE_LANGUAGE_INSTRUCTION,
    answer_from_payload,
    confidence_from_payload,
    fast_first_prompt,
    fast_first_retry_prompt,
    is_reading_question,
    json_object,
)


def _candidate(
    *,
    question: str = "Question text",
    choices: list[str] | tuple[str, ...],
    source_excerpt: str = "Source text",
) -> QuestionSuggestion:
    return QuestionSuggestion(
        chunk_id="chunk-1",
        question=question,
        choices=choices,
        answer="",
        answer_key_source="manual",
        rationale="",
        citation_page=1,
        source_excerpt=source_excerpt,
    )


@pytest.mark.parametrize(
    ("choices", "expected"),
    [
        (["1 しゅこう", "2 しゅっこう", "３ しゅっこん", "4　すいこう"], True),
        (["しゅこう", "しゅっこう", "しゅっこん", "すいこう"], True),
        (["1　コーヒー", "2 ケーキ", "3 ラーメン", "4 スープ"], True),
        (["1 適応", "2 合致"], False),
        (["A", "B"], False),
        ([], False),
        ([""], False),
        (["1 しゅこう", ""], False),
        (["1", "2"], False),
        (["1 "], False),
        (["1 食べる", "2 飲む"], False),
    ],
)
def test_is_reading_question(choices: list[str], expected: bool) -> None:
    assert is_reading_question(choices) is expected


def test_fast_first_prompt_reading_candidate_shape_and_ending() -> None:
    candidate = _candidate(
        question="窓辺の鉢植えに水をやる。",
        choices=["1 そうへん", "2 まどべ", "3 まどへん", "4 そうべ"],
        source_excerpt="1 窓辺の鉢植えに水をやる。",
    )
    prompt = fast_first_prompt(candidate)

    assert (
        "Return only compact JSON with keys target, reading, answer, rationale, confidence."
        in prompt
    )
    assert (
        "First find the target word in the question (the word whose reading is asked). "
        "Write its correct reading in hiragana in reading. "
        "Then set answer to the visible choice whose text matches that reading, "
        "exactly as shown. "
        "Rationale must be concise and user-facing."
        in prompt
    )
    assert "Question: 窓辺の鉢植えに水をやる。" in prompt
    assert "Choices:\n1 そうへん\n2 まどべ\n3 まどへん\n4 そうべ" in prompt
    assert "Source excerpt:\n1 窓辺の鉢植えに水をやる。" in prompt
    assert "Pick the best answer from the choices." not in prompt
    assert prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert prompt.splitlines()[-1] == RATIONALE_LANGUAGE_INSTRUCTION


@pytest.mark.parametrize("prompt_for", [fast_first_prompt, fast_first_retry_prompt])
def test_a_passage_stands_above_its_question_in_the_prompt(prompt_for) -> None:
    candidate = _candidate(
        question="筆者の考えはどれか。",
        choices=["1 適応", "2 合致", "3 妥当", "4 適切"],
        source_excerpt="筆者の考えはどれか。",
    )
    passage = "図書館は夜も開く。\n本を返せるからだ。"
    prompt = prompt_for(replace(candidate, passage=passage))

    without = prompt_for(candidate)
    assert prompt == without.replace("Question:", f"Passage:\n{passage}\nQuestion:", 1)
    # Half a passage could lead to another answer, so a passage that does not fit is left out.
    assert prompt_for(replace(candidate, passage="文" * (MAX_PROMPT_PASSAGE_CHARS + 1))) == without


def test_a_cloze_question_with_kana_choices_is_not_asked_for_a_reading() -> None:
    candidate = _candidate(
        question="41", choices=["1 それでも", "2 それなら"], source_excerpt="41"
    )

    assert "keys target, reading" in fast_first_prompt(candidate)
    assert "keys target, reading" not in fast_first_prompt(replace(candidate, passage="朝の散歩。"))


@pytest.mark.parametrize("prompt_for", [fast_first_prompt, fast_first_retry_prompt])
def test_a_cloze_question_names_its_blank_and_shows_each_choice_in_it(prompt_for) -> None:
    candidate = replace(
        _candidate(question="41", choices=["1 それでも", "2 それなら"], source_excerpt="41"),
        source_question_number="41",
        passage="雨が降った。【41】散歩に行く。",
    )

    assert (
        "Question: Blank 41 of the passage. Which choice belongs in this blank?\n"
        "The sentence with each choice in the blank:\n"
        "1 雨が降った。それでも散歩に行く。\n"
        "2 雨が降った。それなら散歩に行く。\n"
        "Choices:\n"
    ) in prompt_for(candidate)
    # Without a certain place, or without the passage, the question stays as it was read.
    for passage in ("雨が降った。散歩に行く。", "【41】" + "文" * MAX_PROMPT_PASSAGE_CHARS):
        assert "Question: 41\nChoices:\n" in prompt_for(replace(candidate, passage=passage))


@pytest.mark.parametrize("prompt_for", [fast_first_prompt, fast_first_retry_prompt])
def test_the_instruction_of_a_question_without_a_passage_stands_above_it(prompt_for) -> None:
    candidate = _candidate(question="手軽", choices=["1 手軽な朝食。", "2 手軽が降る。"])
    instruction = "問題4 次の言葉の使い方として\n最もよいものを選びなさい。"
    prompt = prompt_for(replace(candidate, section_instruction=instruction))

    task = "Task: 問題4 次の言葉の使い方として 最もよいものを選びなさい。\n"
    assert prompt == prompt_for(candidate).replace("Question:", f"{task}Question:", 1)
    # The instruction of a passage speaks of several questions.
    with_passage = replace(candidate, passage="朝の散歩。")
    assert prompt_for(replace(with_passage, section_instruction=instruction)) == prompt_for(
        with_passage
    )


def test_fast_first_prompt_non_reading_candidate_shape_and_ending() -> None:
    candidate = _candidate(
        question="この計画には無理がある。",
        choices=["1 適応", "2 合致", "3 妥当", "4 適切"],
        source_excerpt="この計画には無理がある。",
    )
    prompt = fast_first_prompt(candidate)

    assert (
        "Return only compact JSON with keys answer, rationale, confidence."
        in prompt
    )
    assert (
        "Answer must be one of the visible choices, exactly as shown, or its leading number. "
        "Rationale must be concise and user-facing; do not include hidden reasoning."
        in prompt
    )
    assert "Question: この計画には無理がある。" in prompt
    assert "Choices:\n1 適応\n2 合致\n3 妥当\n4 適切" in prompt
    assert "Source excerpt:\nこの計画には無理がある。" in prompt
    assert "Pick the best answer from the choices." in prompt
    assert "keys target, reading" not in prompt
    assert prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert prompt.splitlines()[-1] == RATIONALE_LANGUAGE_INSTRUCTION


def test_fast_first_retry_prompt_reading_candidate_shape_and_ending() -> None:
    long_question = "問 " + ("長い問題文" * 200)
    candidate = _candidate(
        question=long_question,
        choices=["1 しゅこう", "2 しゅっこう", "３ しゅっこん", "4　すいこう"],
        source_excerpt="Unique source excerpt that must not appear in retry prompt",
    )
    prompt = fast_first_retry_prompt(candidate)

    assert (
        "Return one JSON object only with target, reading, answer, rationale, and confidence."
        in prompt
    )
    assert "Do not write Markdown, analysis, or prose." in prompt
    assert "First find the target word in the question" in prompt
    assert f"Question: {long_question[:800]}\n" in prompt
    assert long_question[:801] not in prompt
    assert "Source excerpt" not in prompt
    assert "Unique source excerpt" not in prompt
    assert prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert prompt.splitlines()[-1] == RATIONALE_LANGUAGE_INSTRUCTION


def test_fast_first_retry_prompt_non_reading_candidate_shape_and_ending() -> None:
    long_question = "問 " + ("長い問題文" * 200)
    candidate = _candidate(
        question=long_question,
        choices=["1 適応", "2 合致", "3 妥当", "4 適切"],
        source_excerpt="Unique source excerpt that must not appear in retry prompt",
    )
    prompt = fast_first_retry_prompt(candidate)

    assert (
        "Return one JSON object only with answer, rationale, and confidence."
        in prompt
    )
    assert "Do not write Markdown, analysis, or prose." in prompt
    assert "Answer must be one of the four visible choices." in prompt
    assert "Choose the best visible answer." in prompt
    assert "target, reading" not in prompt
    assert f"Question: {long_question[:800]}\n" in prompt
    assert long_question[:801] not in prompt
    assert "Source excerpt" not in prompt
    assert "Unique source excerpt" not in prompt
    assert prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert prompt.splitlines()[-1] == RATIONALE_LANGUAGE_INSTRUCTION


def test_reasoning_prompts_end_with_rationale_language_instruction() -> None:
    system_prompt = _reasoning_system_prompt()
    assert system_prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert system_prompt.endswith(f". {RATIONALE_LANGUAGE_INSTRUCTION}")

    user_prompt = _reasoning_user_prompt("Source chunk text 123", limit=3)
    assert user_prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert user_prompt.splitlines()[-1] == RATIONALE_LANGUAGE_INSTRUCTION
    assert "\nSource chunk text 123\n" in user_prompt

    accepted_candidate = _candidate(
        question="Accepted question stem",
        choices=["1 A", "2 B"],
        source_excerpt="Accepted source",
    )
    supplemental_empty = _supplemental_reasoning_user_prompt(
        "Supplemental source text",
        limit=2,
        accepted=[],
    )
    assert supplemental_empty.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert supplemental_empty.splitlines()[-1] == RATIONALE_LANGUAGE_INSTRUCTION
    assert (
        "No item from the prior response passed strict validation."
        in supplemental_empty
    )

    supplemental_with_accepted = _supplemental_reasoning_user_prompt(
        "Supplemental source text",
        limit=2,
        accepted=[accepted_candidate],
    )
    assert supplemental_with_accepted.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert supplemental_with_accepted.splitlines()[-1] == RATIONALE_LANGUAGE_INSTRUCTION
    assert (
        "Do not repeat these already accepted items:"
        in supplemental_with_accepted
    )


def test_parsing_ignores_extra_target_and_reading_keys() -> None:
    raw_json = (
        '{"target": "窓辺", "reading": "まどべ", "answer": "2", '
        '"rationale": "解說內容", "confidence": "high", "extra_field": 123}'
    )
    payload = json_object(raw_json)
    assert payload["target"] == "窓辺"
    assert payload["reading"] == "まどべ"

    choices = ["1 そうへん", "2 まどべ", "3 まどへん", "4 そうべ"]
    answer = answer_from_payload(payload["answer"], choices)
    assert answer == "2 まどべ"

    confidence = confidence_from_payload(payload["confidence"])
    assert confidence == 0.8
