"""The Question aggregate: a multiple-choice question a learner can edit and practise.

A question is written by hand or generated from a source chunk. Values read back from storage
(answer key source and item kind) are kept as stored, so older rows keep their meaning.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from enum import Enum
from typing import Any

from cert_prep_backend.authoring.domain.models import (
    AnswerKeySource,
    AnswerKeySourceValue,
)
from cert_prep_backend.authoring.domain.order_questions import has_unread_blanks
from cert_prep_backend.platform.errors import ValidationError
from cert_prep_backend.source_library.domain.exam_content import (
    QuestionItemKind,
    QuestionItemKindValue,
)
from cert_prep_contracts.questions import RationaleOrigin

__all__ = ["QuestionEdit", "NewQuestion", "Question"]


class _Unchanged(Enum):
    """The value of a field that an edit does not mention."""

    UNCHANGED = "unchanged"


_UNCHANGED = _Unchanged.UNCHANGED


@dataclass(frozen=True, slots=True)
class NewQuestion:
    """A question the learner writes by hand; it may cite one chunk of a source."""

    question: str = ""
    choices: Sequence[str] = ()
    answer: str | None = None
    answer_key_source: AnswerKeySourceValue = AnswerKeySource.MANUAL
    rationale: str | None = None
    citation_page: int | None = None
    source_excerpt: str | None = None
    confidence: float | None = None
    source_id: str | None = None
    chunk_id: str | None = None
    source_order: int | None = None
    source_question_number: str | None = None
    item_kind: QuestionItemKindValue = QuestionItemKind.UNKNOWN
    group_key: str | None = None
    group_prompt: str | None = None
    passage: str | None = None

    def __post_init__(self) -> None:
        object.__setattr__(self, "choices", tuple(self.choices))

    @property
    def rationale_origin(self) -> RationaleOrigin | None:
        return RationaleOrigin.LEARNER if (self.rationale or "").strip() else None

    @property
    def cites_a_source(self) -> bool:
        return self.source_id is not None or self.chunk_id is not None

    def ensure_source_is_complete(self) -> None:
        """A citation names both the source and the chunk, or neither."""

        if self.cites_a_source and (self.source_id is None or self.chunk_id is None):
            raise ValidationError("Document id and chunk id must be provided together.")


@dataclass(frozen=True, slots=True)
class QuestionEdit:
    """A learner's correction of a question: only the fields given change, and None takes the
    value of a field away. The fields that every question has do not take None."""

    question: str | _Unchanged = _UNCHANGED
    choices: Sequence[str] | _Unchanged = _UNCHANGED
    answer: str | None | _Unchanged = _UNCHANGED
    answer_key_source: AnswerKeySourceValue | _Unchanged = _UNCHANGED
    rationale: str | None | _Unchanged = _UNCHANGED
    citation_page: int | None | _Unchanged = _UNCHANGED
    source_excerpt: str | None | _Unchanged = _UNCHANGED
    confidence: float | None | _Unchanged = _UNCHANGED
    source_order: int | None | _Unchanged = _UNCHANGED
    source_question_number: str | None | _Unchanged = _UNCHANGED
    item_kind: QuestionItemKindValue | _Unchanged = _UNCHANGED
    group_key: str | None | _Unchanged = _UNCHANGED
    group_prompt: str | None | _Unchanged = _UNCHANGED
    passage: str | None | _Unchanged = _UNCHANGED

    def __post_init__(self) -> None:
        if self.choices is not _UNCHANGED:
            object.__setattr__(self, "choices", tuple(self.choices))


_EDITABLE_FIELDS = (
    "question",
    "choices",
    "answer",
    "answer_key_source",
    "rationale",
    "citation_page",
    "source_excerpt",
    "confidence",
    "source_order",
    "source_question_number",
    "item_kind",
    "group_key",
    "group_prompt",
    "passage",
)


@dataclass(frozen=True, slots=True)
class Question:
    """A stored question with its source citation."""

    id: str
    project_id: str
    source_id: str | None
    chunk_id: str | None
    question: str
    choices: tuple[str, ...]
    answer: str | None
    answer_key_source: AnswerKeySourceValue
    rationale: str | None
    rationale_origin: RationaleOrigin | None
    citation_page: int | None
    citation_locator_kind: str
    citation_start_ms: int | None
    citation_end_ms: int | None
    source_excerpt: str | None
    confidence: float | None
    source_order: int | None
    source_question_number: str | None
    item_kind: QuestionItemKindValue
    group_key: str | None
    group_prompt: str | None
    # The text the question is about; the questions with the same group key share it.
    passage: str | None
    created_at: str
    updated_at: str

    @property
    def blanks_not_read(self) -> bool:
        """Whether only the source shows which of its blanks the question asks for."""

        return has_unread_blanks(self)

    def edited(self, edit: QuestionEdit, *, now: str) -> Question:
        """The question after the learner's correction; its source stays the same."""

        changes: dict[str, Any] = {
            field: getattr(edit, field)
            for field in _EDITABLE_FIELDS
            if getattr(edit, field) is not _UNCHANGED
        }
        # The editor sends every field, so a value that comes back as it was is the same.
        is_other_answer = self._is_other_answer(
            changes.get("choices", self.choices), changes.get("answer", self.answer)
        )
        if is_other_answer:
            changes.setdefault("answer_key_source", AnswerKeySource.MANUAL)
        rationale = changes.get("rationale", self.rationale)
        if not _is_same_text(rationale, self.rationale):
            is_written = not _is_same_text(rationale, None)
            changes["rationale_origin"] = RationaleOrigin.LEARNER if is_written else None
        elif is_other_answer and self.rationale_origin != RationaleOrigin.LEARNER:
            # It argues for the former answer; the learner's own words are the learner's to change.
            changes["rationale"] = changes["rationale_origin"] = None
        if "passage" in changes and _is_same_text(changes["passage"], None):
            changes["passage"] = None
        elif self.passage is None and "passage" in changes:
            # The learner adds it to this question alone, and a group has one passage.
            if changes.get("group_key", self.group_key) == self.group_key:
                changes["group_key"] = None
        return replace(self, **changes, updated_at=now)

    def _is_other_answer(self, choices: Sequence[str], answer: str | None) -> bool:
        """Whether the learner chose another answer. The same choice in a corrected spelling is
        none: it stands at the same place, and neither text is that of another choice."""

        if _is_same_text(answer, self.answer):
            return False
        before = [choice.strip() for choice in self.choices]
        after = [choice.strip() for choice in choices]
        old, new = (self.answer or "").strip(), (answer or "").strip()
        is_corrected_spelling = (
            bool(old and new)
            and len(before) == len(after)
            and before.count(old) == after.count(new) == 1
            and before.index(old) == after.index(new)
            and new not in before
            and old not in after
        )
        return not is_corrected_spelling

    def shares_corrected_passage(self, edited: Question) -> bool:
        """Whether the learner's correction of the passage is one for its whole group: the group
        has one passage, not one version for each question. Adding a passage, taking it away or
        moving the question to another group is about the one question."""

        return (
            self.source_id is not None
            and self.group_key is not None
            and edited.group_key == self.group_key
            and self.passage is not None
            and edited.passage is not None
            and edited.passage != self.passage
        )


def _is_same_text(one: str | None, other: str | None) -> bool:
    return (one or "").strip() == (other or "").strip()
