"""The explanation a language model gives for a mistake, on request.

The model may only connect the question with an explanation it did not write itself. Measured
(`.agents/RESEARCH/mistake-analysis-local-model-2026-12-28.md`), 3 % of such explanations were
wrong; with nothing reliable to lean on, or with a word about the chosen answer, 29 % and more.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
import json
import unicodedata

from cert_prep_backend.ai_providers.domain.provider import (
    LLMProvider,
    ProviderHealth,
    StructuredJsonGenerationProvider,
    provider_capability,
)
from cert_prep_backend.platform.errors import LanguageModelUnavailable
from cert_prep_backend.practice.domain.exceptions import ExplanationRefused
from cert_prep_backend.practice.domain.session import PracticeQuestion
from cert_prep_backend.practice.domain.wrong_answer import AnsweredQuestion
from cert_prep_contracts.questions import RationaleOrigin


class ExplanationLanguage(StrEnum):
    """The languages of the interface."""

    TRADITIONAL_CHINESE = "zh-Hant"
    ENGLISH = "en"


_REPLY_FIELDS = ("clue", "link", "check_next_time")
_REPLY_SCHEMA = {
    "type": "object",
    "properties": {field: {"type": "string"} for field in _REPLY_FIELDS},
    "required": list(_REPLY_FIELDS),
}
_QUOTATION_MARKS = "「」『』“”‘’\"'"


@dataclass(frozen=True, slots=True)
class WrongAnswerExplanation:
    attempt_id: str
    # Words of the question that decide the answer; None when the model's quote is not in it.
    clue: str | None
    why_correct: str
    check_next_time: str
    provider: str
    model: str


def explain_wrong_answer(
    provider: LLMProvider, answered: AnsweredQuestion, language: ExplanationLanguage
) -> WrongAnswerExplanation:
    """Ask the model how the question leads to its right answer, given the explanation it has."""

    question = answered.question
    _require_reliable_rationale(question)
    health = _available(provider)
    writer = provider_capability(provider, StructuredJsonGenerationProvider)
    if writer is None:
        raise LanguageModelUnavailable("The configured provider cannot write explanations.")
    prompt = explanation_prompt(question, answered.attempt.selected_answer, language)
    clue, why_correct, check_next_time = _reply_fields(
        writer.generate_structured_json(
            messages=[{"role": "user", "content": prompt}],
            json_schema=_REPLY_SCHEMA,
            num_ctx=8192,
            num_predict=512,
        )
    )
    return WrongAnswerExplanation(
        attempt_id=answered.attempt.id,
        clue=clue if _stands_in(question.question, clue) else None,
        why_correct=why_correct,
        check_next_time=check_next_time,
        provider=health.provider,
        model=health.effective_model or health.model,
    )


def explanation_prompt(
    question: PracticeQuestion, selected_answer: str, language: ExplanationLanguage
) -> str:
    """The prompt that was measured, word by word. Measure again before changing it.

    The English one is English throughout: with only its rule about the language in English,
    the model answered in the language of the other lines.
    """

    choices = "\n".join(f"- {choice}" for choice in question.choices)
    correct_answer = question.correct_answer or ""
    rationale = question.rationale or ""
    excerpt = question.source_excerpt or ""
    if language is ExplanationLanguage.ENGLISH:
        return (
            "The learner answered the question below wrongly. Using only the question and the "
            "textbook explanation, help them see why the correct answer holds.\n"
            "Write in English. Quote Japanese and Chinese words in their original script and do "
            "not replace them with other words.\n"
            "The correct answer is settled. Never write what the question and the textbook do not "
            "say: do not explain what the chosen answer means, and do not add other uses, "
            "readings, examples or rules. Do not refer to a choice by its number. Write every "
            "explanation in English, also when the question or the textbook is in Japanese or "
            "Chinese.\n\n"
            f"Question: {question.question}\nChoices:\n{choices}\n"
            f"The learner chose: {selected_answer}\nCorrect answer: {correct_answer}\n"
            f"Textbook explanation: {rationale}\nTextbook text: {excerpt}\n\n"
            "Fields:\n"
            "clue: the words of the question that decide the answer, copied exactly in the "
            "language of the question, at most ten words or thirty characters.\n"
            "link: in English, one or two sentences on how these words match the textbook "
            "explanation and make the correct answer right.\n"
            "check_next_time: in English, one sentence on which sign in the question to look at "
            "first in a similar question. Do not say to look for the words of the correct answer."
        )
    return (
        "學習者答錯了下面這一題。請只根據題目與教材的解說，幫助他看懂正確答案為什麼成立。\n"
        "用繁體中文（臺灣用語）書寫。日文與英文的詞句保留原文，不要翻譯成別的詞。\n"
        "正確答案已經確定。題目與教材沒有寫的內容一律不要寫：不要解釋所選答案的意思，"
        "不要補充其他用法、讀音、例句或規則。不要用編號稱呼選項。"
        "說明一律用中文寫，日文題也一樣。\n\n"
        f"題目：{question.question}\n選項：\n{choices}\n"
        f"學習者選了：{selected_answer}\n正確答案：{correct_answer}\n"
        f"教材的解說：{rationale}\n教材原文：{excerpt}\n\n"
        "欄位：\n"
        "clue：從題目原文照抄決定答案的詞句，不超過三十個字。\n"
        "link：這個詞句如何對應教材的解說，使正確答案成立，一到兩句。\n"
        "check_next_time：下次遇到同類題目，先看題目中的什麼線索，一句話。不要說去找正確答案的字。"
    )


def _require_reliable_rationale(question: PracticeQuestion) -> None:
    if not (question.rationale or "").strip():
        raise ExplanationRefused(
            "rationale_missing", "The question has no explanation the model could lean on."
        )
    if question.rationale_origin not in {RationaleOrigin.DICTIONARY, RationaleOrigin.LEARNER}:
        raise ExplanationRefused(
            "rationale_written_by_model",
            "The question's explanation was written by the model itself.",
        )


def _available(provider: LLMProvider) -> ProviderHealth:
    try:
        health = provider.health()
    except (RuntimeError, OSError) as exc:
        raise LanguageModelUnavailable(str(exc)) from exc
    if not health.available:
        raise LanguageModelUnavailable(health.detail)
    return health


def _reply_fields(content: str) -> tuple[str, str, str]:
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        raise LanguageModelUnavailable("The model returned an unreadable explanation.") from exc
    values = payload if isinstance(payload, dict) else {}
    clue, link, check_next_time = (_text(values.get(field)) for field in _REPLY_FIELDS)
    if not link or not check_next_time:
        raise LanguageModelUnavailable("The model returned an incomplete explanation.")
    return clue.strip(_QUOTATION_MARKS), link, check_next_time


def _text(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _stands_in(question: str, clue: str) -> bool:
    """Whether the question has these words; spaces and the width of a character may differ."""

    quoted = _comparable(clue)
    return bool(quoted) and quoted in _comparable(question)


def _comparable(text: str) -> str:
    return "".join(unicodedata.normalize("NFKC", text).split())
