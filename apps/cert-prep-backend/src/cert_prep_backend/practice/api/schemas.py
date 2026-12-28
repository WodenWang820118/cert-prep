from __future__ import annotations

from datetime import date

from pydantic import BaseModel, Field

from cert_prep_backend.practice.application.explanations import ExplanationLanguage
from cert_prep_backend.practice.domain.session import PracticeSessionMode, PracticeSessionStatus
from cert_prep_backend.practice.domain.spaced_review import ReviewEffect
from cert_prep_contracts.questions import RationaleOrigin


class PracticeSessionCreate(BaseModel):
    mode: PracticeSessionMode = PracticeSessionMode.RANDOM_DRAW
    source_id: str | None = None
    question_count: int | None = Field(default=None, ge=1, le=100)
    random_seed: int | None = None
    wrong_attempt_ids: list[str] | None = None


class PracticeSessionQuestionRead(BaseModel):
    id: str
    question: str
    choices: list[str]
    answer: str | None
    rationale: str | None
    rationale_origin: RationaleOrigin | None
    citation_page: int | None
    source_excerpt: str | None
    source_id: str | None
    answer_key_source: str | None
    citation_start_ms: int | None = None
    citation_end_ms: int | None = None


class ReviewedAnswerRead(BaseModel):
    """What an answer did to the review of its question, as it was on the day of the answer."""

    effect: ReviewEffect
    # Right answers that count since the last wrong one; three once the mistake is cleared.
    review_days_done: int
    # The learner's local day from which the next right answer counts; null once it is cleared.
    next_review_on: date | None
    # Whether a right answer still counts on the day of this answer.
    is_due: bool
    # The last wrong answer up to this one, which it may be itself.
    last_miss_attempt_id: str
    last_miss_answer: str


class PracticeAttemptRead(BaseModel):
    id: str
    session_id: str
    project_id: str
    question_id: str
    selected_answer: str
    is_correct: bool
    created_at: str
    # Null for an answer from before it was recorded whether a choice had been removed.
    choice_removed: bool | None
    # Null for a right answer to a question that was no mistake.
    review: ReviewedAnswerRead | None


class PracticeSessionSummaryRead(BaseModel):
    id: str
    project_id: str
    mode: PracticeSessionMode
    source_id: str | None
    status: PracticeSessionStatus
    created_at: str


class PracticeSessionList(BaseModel):
    items: list[PracticeSessionSummaryRead]


class PracticeSessionRead(BaseModel):
    id: str
    project_id: str
    question_ids: list[str]
    questions: list[PracticeSessionQuestionRead]
    mode: PracticeSessionMode
    source_id: str | None
    question_count: int
    random_seed: int | None
    status: PracticeSessionStatus
    created_at: str
    completed_at: str | None
    abandoned_at: str | None
    attempts: list[PracticeAttemptRead]


class PracticeAttemptCreate(BaseModel):
    question_id: str
    selected_answer: str = Field(min_length=1)
    # A wrong choice was taken away first: a right answer then does not count as a review.
    choice_removed: bool = False


class SamePassageQuestionRead(BaseModel):
    # Null when the passage has no other question to ask.
    question_id: str | None


class WrongAnswerRead(BaseModel):
    attempt_id: str
    session_id: str
    question_id: str
    question: str
    selected_answer: str
    correct_answer: str | None
    rationale: str | None
    rationale_origin: RationaleOrigin | None
    citation_page: int | None
    source_excerpt: str | None
    source_id: str | None
    created_at: str
    answer_key_source: str | None
    miss_count: int
    # Right answers that counted since the last wrong one; the third one clears the mistake.
    review_days_done: int
    # The learner's local day from which a right answer counts; due when it is today or past.
    next_review_on: date
    is_due: bool
    citation_start_ms: int | None = None
    citation_end_ms: int | None = None


class WrongAnswerList(BaseModel):
    items: list[WrongAnswerRead]


class WrongAnswerRepeatedMissRead(BaseModel):
    question_id: str
    question: str
    source_id: str | None
    citation_page: int | None
    source_excerpt: str | None
    miss_count: int
    last_wrong_at: str
    citation_start_ms: int | None = None
    citation_end_ms: int | None = None


class WrongAnswerClusterRead(BaseModel):
    source_id: str | None
    citation_page: int | None
    current_wrong_count: int
    cleared_count: int
    last_wrong_at: str | None


class WrongAnswerSummaryRead(BaseModel):
    current_wrong_count: int
    cleared_count: int
    last_wrong_date: str | None
    repeated_misses: list[WrongAnswerRepeatedMissRead]
    clusters: list[WrongAnswerClusterRead]


class WrongAnswerExplanationRequest(BaseModel):
    language: ExplanationLanguage


class WrongAnswerExplanationRead(BaseModel):
    attempt_id: str
    # Words of the question that decide the answer; null when the model did not quote the question.
    clue: str | None
    why_correct: str
    check_next_time: str
    provider: str
    model: str


class QuestionRegradeRead(BaseModel):
    question_id: str
    regraded_attempts: int
    latest_attempt_wrong: bool
