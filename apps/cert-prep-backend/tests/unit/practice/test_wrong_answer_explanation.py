"""The model explains a mistake only from an explanation it did not write itself."""

from __future__ import annotations

from dataclasses import replace
import importlib.util
import json
from pathlib import Path

import pytest

from cert_prep_backend.ai_providers.domain.provider import ProviderHealth
from cert_prep_backend.platform.errors import LanguageModelUnavailable
from cert_prep_backend.practice.application.explanations import (
    ExplanationLanguage,
    explain_wrong_answer,
    explanation_prompt,
)
from cert_prep_backend.practice.domain import (
    AnsweredQuestion,
    ExplanationRefused,
    PracticeAttempt,
    PracticeQuestion,
)

CHINESE, ENGLISH = ExplanationLanguage.TRADITIONAL_CHINESE, ExplanationLanguage.ENGLISH
REPLY = {
    "clue": "昨日の会議で",
    "link": "「会議」對應教材的「かいぎ」。",
    "check_next_time": "先看漢字。",
}


def _answered(
    *, rationale: str | None = "「会議」的讀音是「かいぎ」。", origin: str | None = "dictionary"
) -> AnsweredQuestion:
    return AnsweredQuestion(
        attempt=PracticeAttempt(
            id="attempt",
            session_id="session",
            project_id="project",
            question_id="question",
            selected_answer="かいき",
            is_correct=False,
            created_at="2027-03-01T00:00:00+00:00",
        ),
        question=PracticeQuestion(
            id="question",
            question="昨日の 会議で決まった。",
            choices=("かいぎ", "かいき"),
            correct_answer="かいぎ",
            rationale=rationale,
            rationale_origin=origin,
            citation_page=2,
            source_excerpt="会議（かいぎ）",
        ),
    )


class Model:
    provider = "ollama"
    model = "configured-model"

    def __init__(self, reply: object = REPLY, *, available: bool = True) -> None:
        self.reply = reply if isinstance(reply, str) else json.dumps(reply, ensure_ascii=False)
        self.available = available
        self.calls: list[dict] = []

    def health(self) -> ProviderHealth:
        return ProviderHealth(
            provider="ollama",
            model="configured-model",
            effective_model="study-model",
            available=self.available,
            detail="ready" if self.available else "The model is not installed.",
        )

    def generate_structured_json(self, **call) -> str:
        self.calls.append(call)
        return self.reply


@pytest.mark.parametrize("origin", ["dictionary", "learner"])
def test_the_model_explains_from_the_dictionary_or_the_learner(origin: str) -> None:
    model = Model()

    explanation = explain_wrong_answer(model, _answered(origin=origin), CHINESE)

    assert explanation.attempt_id == "attempt"
    assert (explanation.clue, explanation.why_correct, explanation.check_next_time) == (
        "昨日の会議で",
        "「会議」對應教材的「かいぎ」。",
        "先看漢字。",
    )
    assert (explanation.provider, explanation.model) == ("ollama", "study-model")
    # The limits and the reply format that were measured.
    (call,) = model.calls
    assert (call["num_ctx"], call["num_predict"]) == (8192, 512)
    assert call["json_schema"]["required"] == ["clue", "link", "check_next_time"]


@pytest.mark.parametrize(
    ("rationale", "origin", "code"),
    [
        ("Written by the model.", "model", "rationale_written_by_model"),
        ("Of unknown origin.", None, "rationale_written_by_model"),
        (None, None, "rationale_missing"),
        ("  ", "learner", "rationale_missing"),
    ],
)
def test_the_model_is_not_asked_without_a_reliable_explanation(
    rationale: str | None, origin: str | None, code: str
) -> None:
    model = Model()

    with pytest.raises(ExplanationRefused) as refused:
        explain_wrong_answer(model, _answered(rationale=rationale, origin=origin), CHINESE)

    assert refused.value.code == code
    assert model.calls == []


@pytest.mark.parametrize(
    ("quoted", "shown"),
    [
        ("昨日の 会議で決まった。", "昨日の 会議で決まった。"),
        ("「昨日の会議で」", "昨日の会議で"),
        # In the explanation and among the choices, but not in the question.
        ("かいぎ", None),
        ("明日の会議で", None),
        ("", None),
        ("「」", None),
    ],
)
def test_a_quote_that_is_not_in_the_question_is_left_out(quoted: str, shown: str | None) -> None:
    explanation = explain_wrong_answer(Model({**REPLY, "clue": quoted}), _answered(), CHINESE)

    assert explanation.clue == shown
    assert explanation.why_correct == REPLY["link"]


@pytest.mark.parametrize(
    "reply",
    ["no JSON", "[]", {}, {**REPLY, "link": " "}, {**REPLY, "check_next_time": 3}],
)
def test_a_reply_that_cannot_be_used_is_no_explanation(reply: object) -> None:
    with pytest.raises(LanguageModelUnavailable):
        explain_wrong_answer(Model(reply), _answered(), CHINESE)


def test_an_unavailable_model_is_not_asked() -> None:
    model = Model(available=False)

    with pytest.raises(LanguageModelUnavailable, match="The model is not installed."):
        explain_wrong_answer(model, _answered(), CHINESE)
    assert model.calls == []


@pytest.mark.parametrize(
    ("language", "measured_as"), [(CHINESE, "grounded"), (ENGLISH, "grounded-english")]
)
def test_the_prompt_is_the_measured_one(language: ExplanationLanguage, measured_as: str) -> None:
    path = Path(__file__).parents[5] / "tools" / "evaluation" / "mistake-analysis" / "prompts.py"
    spec = importlib.util.spec_from_file_location("measured_prompts", path)
    assert spec is not None and spec.loader is not None
    measured = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(measured)
    answered = _answered()
    question = answered.question

    expected = measured.PROMPTS["explain"][measured_as](
        {
            "question": question.question,
            "choices": list(question.choices),
            "chosen": answered.attempt.selected_answer,
            "correct": question.correct_answer,
            "rationale": question.rationale,
            "excerpt": question.source_excerpt,
        }
    )

    assert explanation_prompt(question, "かいき", language) == expected["prompt"]


def test_the_english_prompt_gives_the_model_no_other_language_to_follow() -> None:
    question = replace(
        _answered().question,
        question="Which key signs?",
        choices=("Private key", "Public key"),
        correct_answer="Private key",
        rationale="The signer's private key signs.",
        source_excerpt="Which key signs?",
    )

    assert explanation_prompt(question, "Public key", ENGLISH).isascii()
