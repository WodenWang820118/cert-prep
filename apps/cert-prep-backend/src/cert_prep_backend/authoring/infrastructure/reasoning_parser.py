from __future__ import annotations

import json
from collections.abc import Sequence
import re
from typing import Any

from cert_prep_backend.source_library.domain.exam_content import (
    QuestionItemKind,
    question_item_kind_from_value,
)
from cert_prep_backend.authoring.domain.exam_chunks import is_of_an_exam
from cert_prep_backend.authoring.domain.models import QuestionSuggestion, SourceChunk
from cert_prep_backend.authoring.domain.order_questions import (
    as_order_question,
    shows_no_place,
    without_invented_blanks,
)
from cert_prep_backend.authoring.domain.question_admission import (
    AdmissionRejection,
    ExtractedQuestion,
    admit_extracted_question,
    has_printed_choices,
)
from cert_prep_backend.authoring.domain.normalization import normalize_answer
from cert_prep_backend.authoring.domain.question_passages import is_already_read, with_passage
from cert_prep_backend.platform.errors import LanguageModelUnavailable


QUESTION_ITEMS_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "chunk_id": {"type": "string"},
                    # Null for a time chunk, which has no page.
                    "citation_page": {"type": ["integer", "null"]},
                    "question": {"type": "string"},
                    "choices": {"type": "array", "items": {"type": "string"}},
                    "answer": {"type": "string"},
                    "answer_key_source": {"type": "string"},
                    "rationale": {"type": "string"},
                    "source_excerpt": {"type": "string"},
                    "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                    "source_order": {"type": "integer"},
                    "source_question_number": {"type": "string"},
                    "item_kind": {"type": "string"},
                    "group_key": {"type": "string"},
                    "group_prompt": {"type": "string"},
                },
                "required": [
                    "citation_page",
                    "question",
                    "choices",
                    "answer",
                    "answer_key_source",
                    "rationale",
                    "source_excerpt",
                    "confidence",
                ],
            },
        }
    },
    "required": ["items"],
}


def json_payload(content: object) -> dict[str, Any]:
    """Read and validate the JSON object in the text of an Ollama chat reply."""

    if not isinstance(content, str):
        raise LanguageModelUnavailable("Ollama returned an unreadable response.")
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        raise LanguageModelUnavailable("Ollama returned invalid JSON.") from exc
    if not isinstance(payload, dict):
        raise LanguageModelUnavailable("Ollama returned a non-object JSON response.")
    return payload


def admit_reasoning_item(
    raw_item: Any,
    chunks_by_page: dict[int, SourceChunk],
    chunks_by_id: dict[str, SourceChunk],
) -> QuestionSuggestion | AdmissionRejection:
    """Map one reasoning JSON item to a question, or name the first check it fails.

    Order: the model's JSON shape, the source page it cites, the content rules of
    ``admit_extracted_question`` (which may clean the stem), then answer and excerpt
    grounding (a question whose blanks were not read needs no answer), and last whether the
    question parser has the question already. Models differ in key names, so
    ``question_stem``/``stem`` are read as the stem when ``question`` is absent (qwen3.5:9b
    answers with ``question_stem``).
    """

    if not isinstance(raw_item, dict):
        return AdmissionRejection.INCOMPLETE_ITEM

    question = _stem(raw_item)
    choices = _unique_texts(raw_item.get("choices"))
    answer = _text(raw_item.get("answer"))
    rationale = user_facing_rationale(raw_item.get("rationale"))
    confidence = _confidence(raw_item.get("confidence"))
    if not question or len(choices) < 2:
        return AdmissionRejection.INCOMPLETE_ITEM
    if confidence is None:
        return AdmissionRejection.INVALID_CONFIDENCE

    chunk = _chunk_for_item(raw_item, chunks_by_page, chunks_by_id)
    if chunk is None:
        return AdmissionRejection.UNRESOLVED_SOURCE
    question = without_invented_blanks(question, choices, chunk)

    admission = admit_extracted_question(
        ExtractedQuestion(
            question=question,
            choices=tuple(choices),
            source_text=chunk.raw_or_text(),
            is_printed=chunk.page_number is not None,
            exam_page=is_of_an_exam(chunk),
        )
    )
    if admission.rejection is not None or admission.question is None:
        return admission.rejection or AdmissionRejection.INCOMPLETE_ITEM
    # The choices that a model wrote into the sentence have left a blank there.
    question = without_invented_blanks(admission.question, choices, chunk)
    chosen = _chosen(answer, choices, admission.choices)
    choices = list(admission.choices)
    if chosen is None and not shows_no_place(question, choices, chunk):
        return (
            AdmissionRejection.ANSWER_NOT_IN_CHOICES
            if answer
            else AdmissionRejection.INCOMPLETE_ITEM
        )

    source_excerpt = (
        _source_excerpt(raw_item.get("source_excerpt"), chunk) or admission.printed_stem
    )
    if not source_excerpt:
        return AdmissionRejection.EXCERPT_NOT_IN_SOURCE
    if not _looks_like_question_item(question, choices, source_excerpt):
        return AdmissionRejection.NOT_A_QUESTION_ITEM

    answer_key_source = _text(raw_item.get("answer_key_source"))
    if answer_key_source not in {"source", "ai_inferred"}:
        answer_key_source = "ai_inferred"
    source_question_number = _text(raw_item.get("source_question_number")) or None
    item_kind = question_item_kind_from_value(_text(raw_item.get("item_kind")))
    if item_kind in (QuestionItemKind.ABOUT_A_TEXT, QuestionItemKind.WORD_ORDER):
        # The learner is sent to the source for it, so the page has to show it.
        item_kind = QuestionItemKind.UNKNOWN
    group_key = _text(raw_item.get("group_key")) or None
    group_prompt = _text(raw_item.get("group_prompt")) or None

    suggestion = QuestionSuggestion(
        chunk_id=chunk.id,
        question=question,
        choices=choices,
        answer=chosen or "",
        answer_key_source=answer_key_source,
        rationale=rationale,
        citation_page=chunk.page_number,
        source_excerpt=source_excerpt,
        confidence=confidence,
        source_order=_optional_int(raw_item.get("source_order")),
        source_question_number=source_question_number,
        item_kind=item_kind,
        group_key=group_key,
        group_prompt=group_prompt,
    )
    if is_already_read(suggestion, chunk):
        return AdmissionRejection.ALREADY_READ
    # The passage is what the source prints, whatever the model saw or wrote.
    return as_order_question(with_passage(suggestion, chunk, can_hold_page_print=True), chunk)


def _chosen(answer: str, choices: list[str], printed_choices: Sequence[str]) -> str | None:
    """The printed choice that is the answer. The model can have written the answer in full and
    the choice not."""

    answer = normalize_answer(answer, choices)
    if answer in choices:
        answer = printed_choices[choices.index(answer)]
    answer = normalize_answer(answer, printed_choices)
    return answer if answer in printed_choices else None


def refused_question(
    raw_item: Any, rejection: AdmissionRejection, chunks: Sequence[SourceChunk]
) -> QuestionSuggestion | None:
    """The question that a refused item is about, when one of these chunks prints its choices. On
    pages with nothing but a text a model makes questions up; it writes choices of its own, or puts
    sentences of the text below the instruction of the section. Those are none."""

    if rejection in (
        AdmissionRejection.ALREADY_READ,
        AdmissionRejection.SECTION_INSTRUCTION,
        AdmissionRejection.NOT_A_QUESTION_ITEM,
    ):
        return None
    choices = _unique_texts(raw_item.get("choices")) if isinstance(raw_item, dict) else []
    chunk = next((c for c in chunks if has_printed_choices(choices, c.raw_or_text())), None)
    if chunk is None:
        return None
    return QuestionSuggestion(
        chunk_id=chunk.id,
        question=_stem(raw_item),
        choices=choices,
        answer=_text(raw_item.get("answer")),
        answer_key_source="ai_inferred",
        rationale="",
        citation_page=chunk.page_number,
        source_excerpt=_text(raw_item.get("source_excerpt")),
        source_question_number=_text(raw_item.get("source_question_number")) or None,
    )


def _stem(raw_item: dict[str, Any]) -> str:
    return _text(raw_item.get("question", raw_item.get("question_stem", raw_item.get("stem"))))


def _chunk_for_item(
    raw_item: dict[str, Any],
    chunks_by_page: dict[int, SourceChunk],
    chunks_by_id: dict[str, SourceChunk],
) -> SourceChunk | None:
    chunk_id = _text(raw_item.get("chunk_id"))
    raw_page = raw_item.get("citation_page")
    page_number = _citation_page(raw_page)
    # A null or empty page is no claim; an unreadable one ("8 or 9") is rejected.
    if raw_page not in (None, "") and page_number is None:
        return None
    if chunk_id:
        chunk = chunks_by_id.get(chunk_id)
        if chunk is None:
            return None
        # A time chunk has no page, so a page given for it claims nothing to check.
        if (
            page_number is not None
            and chunk.page_number is not None
            and page_number != chunk.page_number
        ):
            return None
        return chunk
    if page_number is None:
        return None
    return chunks_by_page.get(page_number)


def _citation_page(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str):
        match = re.fullmatch(r"(?:page-|p\.)?([0-9]+)", value.strip())
        if match is not None:
            return int(match.group(1))
    return None


def _source_excerpt(raw_excerpt: Any, chunk: SourceChunk) -> str:
    excerpt = _text(raw_excerpt)
    if not excerpt:
        return ""

    source = chunk.raw_or_text()
    if excerpt in source:
        return excerpt
    return _whitespace_aligned_source_excerpt(excerpt, source)


def _whitespace_aligned_source_excerpt(excerpt: str, source: str) -> str:
    excerpt_without_whitespace = "".join(
        character for character in excerpt if not character.isspace()
    )
    if not excerpt_without_whitespace:
        return ""

    source_characters: list[str] = []
    source_indices: list[int] = []
    for index, character in enumerate(source):
        if character.isspace():
            continue
        source_characters.append(character)
        source_indices.append(index)

    start = "".join(source_characters).find(excerpt_without_whitespace)
    if start < 0:
        return ""
    end = start + len(excerpt_without_whitespace) - 1
    return source[source_indices[start] : source_indices[end] + 1]


def _looks_like_question_item(question: str, choices: list[str], source_excerpt: str) -> bool:
    combined = f"{question} {source_excerpt}".lower()
    japanese_version_notice = (
        "\u3053\u306e\u8a66\u9a13\u554f\u984c\u306b\u306f\u8907\u6570"
        "\u306e\u30d0\u30fc\u30b8\u30e7\u30f3"
    )
    japanese_version_notice_without_prefix = (
        "\u8a66\u9a13\u554f\u984c\u306b\u306f\u8907\u6570"
        "\u306e\u30d0\u30fc\u30b8\u30e7\u30f3"
    )
    rejected_markers = (
        "this test paper has multiple versions",
        japanese_version_notice,
        japanese_version_notice_without_prefix,
        "copyright",
        "general instructions",
        "do not open",
    )
    if any(marker in combined for marker in rejected_markers):
        return False

    has_question_marker = any(marker in combined for marker in ("question", "mondai", "jlpt"))
    has_choice_marker = any(_starts_with_choice_marker(choice) for choice in choices)
    return has_question_marker or has_choice_marker or len(choices) >= 2


def _starts_with_choice_marker(text: str) -> bool:
    stripped = text.strip()
    return any(
        stripped.startswith(marker)
        for marker in ("1", "2", "3", "4", "A", "B", "C", "D", "(1)", "(2)", "(3)", "(4)")
    )


def _unique_texts(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    items: list[str] = []
    for item in value:
        text = _text(item)
        if text and text not in items:
            items.append(text)
    return items


def _text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def _optional_int(value: Any) -> int | None:
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.isdigit():
        return int(value)
    return None


def _confidence(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        confidence = float(value)
    elif isinstance(value, str):
        try:
            confidence = float(value)
        except ValueError:
            return None
    else:
        return None
    if 0 <= confidence <= 1:
        return confidence
    return None


def user_facing_rationale(value: Any) -> str:
    """The explanation in a model's reply, without what it wrote while thinking."""

    rationale = _text(value)
    if not rationale:
        return ""
    rationale = re.sub(r"(?is)<think>.*?</think>", "", rationale)
    rationale = re.sub(r"(?im)^.*chain[- ]of[- ]thought.*$", "", rationale)
    rationale = re.sub(r"(?im)^.*hidden reasoning.*$", "", rationale)
    return " ".join(rationale.split())
