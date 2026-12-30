from __future__ import annotations

from dataclasses import asdict

from pydantic import BaseModel, Field

from cert_prep_backend.source_library.domain.exam_content import QuestionItemKind, QuestionItemKindValue
from cert_prep_backend.authoring.domain.models import (
    AnswerKeySource,
    AnswerKeySourceValue,
    QuestionGenerationStrategy,
)
from cert_prep_backend.authoring.domain.generation import (
    QuestionGenerationJobStatus,
    ManualQuestionGenerationFailure,
    ManualQuestionGenerationStatus,
)
from cert_prep_backend.authoring.domain.question import Question
from cert_prep_contracts.questions import RationaleOrigin


class QuestionGenerateRequest(BaseModel):
    limit: int = Field(default=5, ge=1, le=50)
    strategy: QuestionGenerationStrategy = QuestionGenerationStrategy.DETERMINISTIC_ONLY


class QuestionCreate(BaseModel):
    question: str = ""
    choices: list[str] = Field(default_factory=list)
    answer: str | None = None
    answer_key_source: AnswerKeySourceValue = AnswerKeySource.MANUAL
    rationale: str | None = None
    citation_page: int | None = Field(default=None, ge=1)
    source_excerpt: str | None = None
    confidence: float | None = Field(default=None, ge=0, le=1)
    source_id: str | None = None
    chunk_id: str | None = None
    source_order: int | None = Field(default=None, ge=0)
    source_question_number: str | None = None
    item_kind: QuestionItemKindValue = QuestionItemKind.UNKNOWN
    group_key: str | None = None
    group_prompt: str | None = None
    passage: str | None = None


class QuestionUpdate(BaseModel):
    """Only the fields that are sent change, so no default is ever stored. Null takes a value
    away; the fields that every question has refuse it."""

    question: str = ""
    choices: list[str] = Field(default_factory=list)
    answer: str | None = None
    answer_key_source: AnswerKeySourceValue = AnswerKeySource.MANUAL
    rationale: str | None = None
    citation_page: int | None = Field(default=None, ge=1)
    source_excerpt: str | None = None
    confidence: float | None = Field(default=None, ge=0, le=1)
    source_order: int | None = Field(default=None, ge=0)
    source_question_number: str | None = None
    item_kind: QuestionItemKindValue = QuestionItemKind.UNKNOWN
    group_key: str | None = None
    group_prompt: str | None = None
    passage: str | None = None


class QuestionRead(BaseModel):
    id: str
    project_id: str
    source_id: str | None
    chunk_id: str | None
    question: str
    choices: list[str]
    answer: str | None
    answer_key_source: AnswerKeySourceValue
    rationale: str | None
    rationale_origin: RationaleOrigin | None
    citation_page: int | None
    citation_locator_kind: str = "page"
    citation_start_ms: int | None = None
    citation_end_ms: int | None = None
    source_excerpt: str | None
    confidence: float | None
    source_order: int | None
    source_question_number: str | None
    item_kind: QuestionItemKindValue
    group_key: str | None
    group_prompt: str | None
    # The text a reading question is about. A correction changes it for every question of the
    # source with the same group key.
    passage: str | None
    # It asks for the choice at the star, and only the source shows which of its blanks that is.
    blanks_not_read: bool
    created_at: str
    updated_at: str

    @classmethod
    def from_question(cls, question: Question) -> QuestionRead:
        return cls(**asdict(question), blanks_not_read=question.blanks_not_read)


class QuestionList(BaseModel):
    items: list[QuestionRead]


class QuestionGenerationJobRead(BaseModel):
    id: str
    project_id: str
    source_id: str
    chunk_id: str
    # The chunk's page; null for a time chunk (a recording's), which has no page.
    page_number: int | None
    strategy: QuestionGenerationStrategy
    status: QuestionGenerationJobStatus
    phase: str
    cancellable: bool
    provider: str
    model: str
    effective_provider: str | None
    effective_model: str | None
    fallback_reason: str | None
    generated_count: int
    retry_count: int
    last_error: str | None
    created_at: str
    updated_at: str


class QuestionGenerationJobList(BaseModel):
    items: list[QuestionGenerationJobRead]


class UnavailableQuestionBlockRead(BaseModel):
    status: str = "needs_review"
    chunk_id: str
    # The block's page; null when it comes from a time chunk, which has no page.
    citation_page: int | None
    source_excerpt: str
    source_order: int | None = None
    source_question_number: str | None = None
    reason: str


class ManualQuestionGenerationRead(BaseModel):
    id: str
    project_id: str
    source_id: str
    limit: int
    strategy: QuestionGenerationStrategy
    status: ManualQuestionGenerationStatus
    phase: str
    cancellable: bool
    provider: str
    model: str
    effective_provider: str | None = None
    effective_model: str | None = None
    fallback_reason: str | None = None
    generated_count: int
    # Of the pages that the request works on. Both are 0 before it is planned, and when there is
    # nothing to do or only a recording, which has no pages.
    pages_done: int
    pages_total: int
    unavailable_blocks: list[UnavailableQuestionBlockRead] = Field(default_factory=list)
    error: ManualQuestionGenerationFailure | None = None
    created_at: str
    updated_at: str
    commit_started_at: str | None = None


class ManualQuestionGenerationList(BaseModel):
    items: list[ManualQuestionGenerationRead]
