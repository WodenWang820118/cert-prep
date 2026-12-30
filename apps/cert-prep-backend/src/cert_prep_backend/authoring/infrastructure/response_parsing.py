from __future__ import annotations

from collections.abc import Sequence
import json
import re
from typing import Any

from cert_prep_backend.authoring.domain.cloze_sentence import sentence_with_choices
from cert_prep_backend.authoring.domain.models import QuestionSuggestion
from cert_prep_backend.platform.errors import LanguageModelUnavailable

RATIONALE_LANGUAGE_INSTRUCTION = (
    "解說（rationale）必須用繁體中文（台灣用語）撰寫，不可用日文或英文；日文原文只放在「」裡引用。"
)

# The prompt runs in a context of 4 096 tokens with 512 of them for the answer. The study model
# counts about half a token for a character of a Japanese passage, and one of this length leaves
# the prompt below half of the context.
MAX_PROMPT_PASSAGE_CHARS = 2_400

_READING_CHOICE_PATTERN = re.compile(
    r"^\s*(?:[0-9０-９]+[.．、\)）]?\s*)?"
    r"[\u3040-\u309f\u30a0-\u30ffー][\u3040-\u309f\u30a0-\u30ffー \t\u3000]*$"
)


def is_reading_question(choices: Sequence[str]) -> bool:
    if not choices:
        return False
    return all(
        isinstance(choice, str) and bool(_READING_CHOICE_PATTERN.match(choice))
        for choice in choices
    )


def _passage_lines(candidate: QuestionSuggestion) -> str:
    """The passage above the question, or nothing when it would not fit: half a passage could
    lead to an answer that the rest of it contradicts."""

    passage = candidate.passage or ""
    return f"Passage:\n{passage}\n" if 0 < len(passage) <= MAX_PROMPT_PASSAGE_CHARS else ""


def _instruction_line(candidate: QuestionSuggestion) -> str:
    """What a question without a passage asks for: the stem does not say that a word is to be
    replaced, or that the choices use it."""

    instruction = " ".join((candidate.section_instruction or "").split())
    return f"Task: {instruction}\n" if instruction and candidate.passage is None else ""


def _cloze_question(candidate: QuestionSuggestion) -> str:
    """What a cloze question asks. As it is read it is only the number of its blank, so the
    sentence is shown with each choice. Nothing for another question, or when the place of the
    blank is not certain."""

    number = candidate.question.strip()
    if number != candidate.source_question_number or not _passage_lines(candidate):
        return ""
    sentences = sentence_with_choices(candidate.passage or "", number, candidate.choices)
    if not sentences:
        return ""
    return "\n".join(
        [
            f"Blank {number} of the passage. Which choice belongs in this blank?",
            "The sentence with each choice in the blank:",
            *sentences,
        ]
    )


def _asks_for_a_reading(candidate: QuestionSuggestion) -> bool:
    # The choices of a cloze question can be kana words too, but it has a passage.
    return candidate.passage is None and is_reading_question(candidate.choices)


def fast_first_prompt(candidate: QuestionSuggestion) -> str:
    choices = "\n".join(str(choice) for choice in candidate.choices)
    if _asks_for_a_reading(candidate):
        return (
            "Return only compact JSON with keys target, reading, answer, rationale, confidence. "
            "First find the target word in the question (the word whose reading is asked). "
            "Write its correct reading in hiragana in reading. "
            "Then set answer to the visible choice whose text matches that reading, "
            "exactly as shown. "
            "Rationale must be concise and user-facing.\n"
            f"Question: {candidate.question}\n"
            f"Choices:\n{choices}\n"
            f"Source excerpt:\n{candidate.source_excerpt}\n"
            f"{RATIONALE_LANGUAGE_INSTRUCTION}"
        )
    return (
        "Return only compact JSON with keys answer, rationale, confidence. "
        "Answer must be one of the visible choices, exactly as shown, or its leading number. "
        "Rationale must be concise and user-facing; do not include hidden reasoning.\n"
        f"{_passage_lines(candidate)}"
        f"{_instruction_line(candidate)}"
        f"Question: {_cloze_question(candidate) or candidate.question}\n"
        f"Choices:\n{choices}\n"
        f"Source excerpt:\n{candidate.source_excerpt}\n"
        "Pick the best answer from the choices.\n"
        f"{RATIONALE_LANGUAGE_INSTRUCTION}"
    )


def fast_first_retry_prompt(candidate: QuestionSuggestion) -> str:
    choices = "\n".join(str(choice) for choice in candidate.choices)
    if _asks_for_a_reading(candidate):
        return (
            "Return one JSON object only with target, reading, answer, rationale, "
            "and confidence. Do not write Markdown, analysis, or prose. "
            "First find the target word in the question (the word whose reading is asked). "
            "Write its correct reading in hiragana in reading. "
            "Then set answer to the visible choice whose text matches that reading, "
            "exactly as shown. "
            "Rationale must be concise and user-facing.\n"
            f"Question: {candidate.question[:800]}\n"
            f"Choices:\n{choices}\n"
            f"{RATIONALE_LANGUAGE_INSTRUCTION}"
        )
    return (
        "Return one JSON object only with answer, rationale, and confidence. "
        "Do not write Markdown, analysis, or prose. "
        "Answer must be one of the four visible choices.\n"
        f"{_passage_lines(candidate)}"
        f"{_instruction_line(candidate)}"
        f"Question: {_cloze_question(candidate) or candidate.question[:800]}\n"
        f"Choices:\n{choices}\n"
        "Choose the best visible answer.\n"
        f"{RATIONALE_LANGUAGE_INSTRUCTION}"
    )


def json_object(content: object) -> dict[str, Any]:
    if not isinstance(content, str):
        return {}
    try:
        payload = json.loads(content)
    except json.JSONDecodeError:
        return {}
    return payload if isinstance(payload, dict) else {}


def json_object_or_unavailable(content: object, *, provider_label: str) -> dict[str, Any]:
    payload = json_object(content)
    if not payload:
        raise LanguageModelUnavailable(f"{provider_label} returned invalid JSON.")
    return payload


def answer_from_payload(value: Any, choices: Sequence[str]) -> str | None:
    if not isinstance(value, str | int | float):
        return None
    answer = str(value).strip()
    if not answer:
        return None

    normalized_answer = _normalize_answer(answer)
    for choice in choices:
        if _normalize_answer(choice) == normalized_answer:
            return choice

    if answer.isdigit():
        for choice in choices:
            if choice.strip().startswith(answer):
                return choice

    for choice in choices:
        normalized_choice = _normalize_answer(choice)
        if normalized_answer in normalized_choice or normalized_choice in normalized_answer:
            return choice
    return None


def confidence_from_payload(value: Any) -> float | None:
    if isinstance(value, int | float):
        return max(0.0, min(1.0, float(value)))
    if isinstance(value, str):
        value_lower = value.strip().lower()
        if value_lower in {"high", "confident"}:
            return 0.8
        if value_lower in {"medium", "moderate"}:
            return 0.6
        if value_lower in {"low", "uncertain"}:
            return 0.4
        try:
            return max(0.0, min(1.0, float(value_lower)))
        except ValueError:
            return None
    return None


def _normalize_answer(value: str) -> str:
    return " ".join(value.strip().lower().split())
