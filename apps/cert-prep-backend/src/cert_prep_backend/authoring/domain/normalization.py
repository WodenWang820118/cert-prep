from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence

from cert_prep_backend.authoring.domain.models import QuestionSuggestion


_CHOICE_MARKER_PREFIX = re.compile(
    r"^\s*(?:\([1-4A-Da-d]\)|[1-4A-Da-d](?:[.)、．:：-]|\s))\s*"
)


def normalize_answer(answer: str, choices: Sequence[str]) -> str:
    if answer in choices:
        return answer

    normalized = answer.strip().rstrip(".:")
    letter_to_index = {"A": 0, "B": 1, "C": 2, "D": 3, "1": 0, "2": 1, "3": 2, "4": 3}
    index = letter_to_index.get(normalized.upper())
    if index is not None and index < len(choices):
        return choices[index]

    for choice in choices:
        stripped = choice.strip()
        if stripped.startswith(f"{normalized}.") or stripped.startswith(f"{normalized} "):
            return choice

    answer_text = _as_compared(normalized)
    # An answer with a label belongs to the choice with this label only.
    matching_choices = [
        choice
        for choice in choices
        if answer_text in (_as_compared(choice), _as_compared(_without_marker(choice)))
    ]
    if answer_text and len(matching_choices) == 1:
        return matching_choices[0]
    return answer


def _without_marker(value: str) -> str:
    return _CHOICE_MARKER_PREFIX.sub("", unicodedata.normalize("NFKC", value), count=1)


def _as_compared(text: str) -> str:
    return "".join(unicodedata.normalize("NFKC", text).split()).rstrip(".:").casefold()


def as_editable_question(suggestion: QuestionSuggestion) -> QuestionSuggestion:
    """Normalize provider suggestions into immediately playable editable questions."""

    return QuestionSuggestion(
        chunk_id=suggestion.chunk_id,
        question=suggestion.question,
        choices=suggestion.choices,
        answer=suggestion.answer,
        answer_key_source=suggestion.answer_key_source,
        rationale=suggestion.rationale,
        citation_page=suggestion.citation_page,
        source_excerpt=suggestion.source_excerpt,
        confidence=suggestion.confidence,
        source_order=suggestion.source_order,
        source_question_number=suggestion.source_question_number,
        item_kind=suggestion.item_kind,
        group_key=suggestion.group_key,
        group_prompt=suggestion.group_prompt,
        rationale_origin=suggestion.rationale_origin,
        section_instruction=suggestion.section_instruction,
        passage=suggestion.passage,
    )


def dedupe_suggestions(
    suggestions: Sequence[QuestionSuggestion], limit: int
) -> list[QuestionSuggestion]:
    """Deduplicate generated suggestions while preserving source order."""

    deduped: list[QuestionSuggestion] = []
    seen: set[tuple[str, str, str]] = set()
    for suggestion in suggestions:
        key = (
            suggestion.chunk_id,
            suggestion.source_question_number or "",
            suggestion.question.strip().casefold(),
        )
        if key in seen:
            continue
        seen.add(key)
        deduped.append(suggestion)
        if len(deduped) >= limit:
            break
    return deduped
