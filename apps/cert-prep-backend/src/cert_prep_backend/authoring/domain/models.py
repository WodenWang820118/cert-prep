from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from enum import StrEnum
from hashlib import sha256
from typing import TypeAlias

from cert_prep_backend.source_library.domain import source
from cert_prep_contracts.questions import RationaleOrigin
from cert_prep_backend.source_library.domain.exam_content import (
    ContentProfileValue,
    QuestionItemKind,
    QuestionItemKindValue,
    question_item_kind_from_value,
)
from cert_prep_backend.source_library.domain.exam_passages import ExamPassages
from cert_prep_backend.source_library.domain.exam_questions import ExamQuestions
from cert_prep_backend.source_library.domain.exam_unread_texts import QuestionWithoutInstruction


class QuestionGenerationStrategy(StrEnum):
    DETERMINISTIC_ONLY = "deterministic_only"
    HYBRID_REASONING = "hybrid_reasoning"


class AnswerKeySource(StrEnum):
    MANUAL = "manual"
    SOURCE = "source"
    AI_INFERRED = "ai_inferred"


QuestionGenerationStrategyValue: TypeAlias = QuestionGenerationStrategy | str
AnswerKeySourceValue: TypeAlias = AnswerKeySource | str

DEFAULT_MANUAL_ANSWER_KEY_SOURCE = AnswerKeySource.MANUAL
DEFAULT_GENERATED_ANSWER_KEY_SOURCE = AnswerKeySource.AI_INFERRED


@dataclass(frozen=True, slots=True)
class PagePart:
    """A part of a page's text that one prompt asks about."""

    index: int
    start: int
    end: int
    # A question belongs to the part in which it begins between these places. The neighbours show
    # it, too, but perhaps not all of it.
    questions_from: int
    questions_to: int


@dataclass(frozen=True, slots=True)
class SourceChunk:
    id: str
    # A page chunk's page; None for a time chunk (a recording's), which start_ms and end_ms
    # locate instead.
    page_number: int | None
    text: str
    source_excerpt: str = ""
    chunk_index: int = 0
    raw_text: str = ""
    line_start: int | None = None
    line_end: int | None = None
    line_count: int = 0
    content_profile: ContentProfileValue = "unknown"
    source_id: str | None = None
    locator_kind: str = "page"
    start_ms: int | None = None
    end_ms: int | None = None
    # The passages of the whole source, which a question on this page can be about.
    passages: ExamPassages = field(default=ExamPassages(), repr=False, compare=False)
    # The questions of the whole source. None until its pages have been read together.
    questions: ExamQuestions | None = field(default=None, repr=False, compare=False)
    # The questions of the whole source that no numbered instruction puts in a group.
    without_instruction: tuple[QuestionWithoutInstruction, ...] = field(
        default=(), repr=False, compare=False
    )
    # What the source prints below an instruction that asks for the word at the star, by page.
    order_question_texts: Mapping[int, str] = field(
        default_factory=dict, repr=False, compare=False
    )
    # Whether the page before or after this one prints exam content.
    is_beside_an_exam_page: bool = field(default=False, repr=False, compare=False)
    # What a prompt shows of the page. None for all of it.
    part: PagePart | None = None

    def excerpt_or_text_prefix(self, max_chars: int = 500) -> str:
        return self.source_excerpt or self.text[:max_chars]

    def raw_or_text(self) -> str:
        return self.raw_text or self.text

    def text_in_prompt(self) -> str:
        text = self.raw_or_text()
        return (text if self.part is None else text[self.part.start : self.part.end]).strip()

    def locator_label(self) -> str:
        """Where the chunk is in its source, as a prompt shows it: its page, or the time span
        of a time chunk in milliseconds."""

        if self.page_number is None:
            return f"time:{self.start_ms}-{self.end_ms}ms"
        return f"page:{self.page_number}"


def to_source_chunk(chunk: source.SourceChunk) -> SourceChunk:
    """The Source Library chunk as a question source, keeping edited audio text canonical."""

    return SourceChunk(
        id=chunk.id,
        page_number=chunk.page_number,
        chunk_index=chunk.chunk_index,
        text=chunk.text,
        raw_text=chunk.text if chunk.locator_kind == "time" else chunk.raw_text,
        source_excerpt=chunk.source_excerpt,
        line_start=chunk.line_start,
        line_end=chunk.line_end,
        line_count=chunk.line_count,
        content_profile=chunk.content_profile,
        source_id=chunk.source_id,
        locator_kind=chunk.locator_kind,
        start_ms=chunk.start_ms,
        end_ms=chunk.end_ms,
    )


@dataclass(frozen=True, slots=True)
class QuestionSuggestion:
    chunk_id: str
    question: str
    choices: Sequence[str]
    answer: str
    answer_key_source: AnswerKeySource | str
    rationale: str
    # The cited chunk's page; None when the chunk is a time chunk, which has no page.
    citation_page: int | None
    source_excerpt: str
    confidence: float | None = None
    source_order: int | None = None
    source_question_number: str | None = None
    item_kind: QuestionItemKindValue = QuestionItemKind.UNKNOWN
    group_key: str | None = None
    group_prompt: str | None = None
    # What a question writer writes is the model's, unless it looked it up in the dictionary.
    rationale_origin: RationaleOrigin | None = RationaleOrigin.MODEL
    section_instruction: str | None = None
    # The text a reading question is about, shared by the questions of its group.
    passage: str | None = None

    def __post_init__(self) -> None:
        object.__setattr__(self, "choices", tuple(self.choices))
        object.__setattr__(
            self,
            "answer_key_source",
            answer_key_source_from_value(self.answer_key_source),
        )
        object.__setattr__(self, "item_kind", question_item_kind_from_value(self.item_kind))
        if not self.rationale.strip():
            object.__setattr__(self, "rationale_origin", None)
        if self.confidence is not None:
            object.__setattr__(self, "confidence", float(self.confidence))

    def to_serialized(self) -> dict[str, object]:
        return {
            "chunk_id": self.chunk_id,
            "question": self.question,
            "choices": list(self.choices),
            "answer": self.answer,
            "answer_key_source": self.answer_key_source.value,
            "rationale": self.rationale,
            "citation_page": self.citation_page,
            "source_excerpt": self.source_excerpt,
            "confidence": self.confidence,
            "source_order": self.source_order,
            "source_question_number": self.source_question_number,
            "item_kind": self.item_kind.value,
            "group_key": self.group_key,
            "group_prompt": self.group_prompt,
            "passage": self.passage,
        }


@dataclass(frozen=True, slots=True)
class UnavailableQuestionBlock:
    """A parsed source block that was retained but could not become playable."""

    chunk_id: str
    citation_page: int | None
    source_excerpt: str
    source_order: int | None
    source_question_number: str | None
    reason: str
    status: str = "needs_review"

    def to_serialized(self) -> dict[str, object]:
        return {
            "chunk_id": self.chunk_id,
            "citation_page": self.citation_page,
            "source_excerpt": self.source_excerpt,
            "source_order": self.source_order,
            "source_question_number": self.source_question_number,
            "reason": self.reason,
            "status": self.status,
        }


@dataclass(frozen=True, slots=True)
class FoundQuestions:
    """The questions that a model found in chunks. The answer is complete when the model saw their
    whole text and stopped because it found no more, not because it had given as many as it was
    asked for."""

    suggestions: list[QuestionSuggestion]
    is_complete: bool
    # Questions of the chunks that the model wrote so badly that they were not admitted. Asked
    # again, it can write them better.
    refused: Sequence[QuestionSuggestion] = ()


@dataclass(frozen=True, slots=True)
class SearchedPage:
    """An exam page that a model has answered in full. That holds for the text the page had, for
    this model and for the way it was asked; when one of them is another, the page is open."""

    chunk_id: str
    model: str
    text_digest: str
    search_version: int

    @classmethod
    def of(cls, chunk: SourceChunk, model: str, search_version: int) -> SearchedPage:
        text_digest = sha256(chunk.raw_or_text().encode()).hexdigest()
        return cls(chunk.id, model, text_digest, search_version)


@dataclass(frozen=True, slots=True)
class QuestionGenerationResult:
    suggestions: list[QuestionSuggestion]
    unavailable_blocks: list[UnavailableQuestionBlock]
    # The pages that need not be asked for again once the suggestions are stored.
    searched_pages: list[SearchedPage] = field(default_factory=list)


def answer_key_source_from_value(
    value: AnswerKeySource | str | None,
    *,
    default: AnswerKeySource = DEFAULT_GENERATED_ANSWER_KEY_SOURCE,
) -> AnswerKeySource:
    if isinstance(value, AnswerKeySource):
        return value
    if isinstance(value, str):
        try:
            return AnswerKeySource(value)
        except ValueError:
            return default
    return default


