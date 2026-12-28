from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status

from cert_prep_backend.api.errors import (
    ApiErrorRead,
    api_error,
    not_found_error,
    validation_error,
)
from cert_prep_backend.ai_providers.domain.provider import LLMProvider
from cert_prep_backend.platform.database import utc_now
from cert_prep_backend.platform.errors import (
    LanguageModelUnavailable,
    NotFoundError,
    ValidationError,
)
from cert_prep_backend.practice.api.schemas import (
    PracticeAttemptCreate,
    PracticeAttemptRead,
    PracticeSessionCreate,
    PracticeSessionList,
    PracticeSessionQuestionRead,
    PracticeSessionRead,
    PracticeSessionSummaryRead,
    QuestionRegradeRead,
    ReviewedAnswerRead,
    SamePassageQuestionRead,
    WrongAnswerClusterRead,
    WrongAnswerExplanationRead,
    WrongAnswerExplanationRequest,
    WrongAnswerList,
    WrongAnswerRead,
    WrongAnswerRepeatedMissRead,
    WrongAnswerSummaryRead,
)
from cert_prep_backend.practice.application import use_cases
from cert_prep_backend.practice.application.explanations import WrongAnswerExplanation
from cert_prep_backend.practice.application.ports import PracticeStore
from cert_prep_backend.practice.application.use_cases import (
    PracticeSessionDetails,
    QuestionRegrade,
    SubmittedAnswer,
)
from cert_prep_backend.practice.domain.attempt import PracticeAttempt
from cert_prep_backend.practice.domain.exceptions import (
    ExplanationRefused,
    PracticeSessionConflict,
)
from cert_prep_backend.practice.domain.session import PracticeQuestion, PracticeSession
from cert_prep_backend.practice.domain.spaced_review import ReviewedAnswer
from cert_prep_backend.practice.domain.wrong_answer import WrongAnswer, WrongAnswerSummary


router = APIRouter(prefix="/projects/{project_id}", tags=["practice"])
PRACTICE_SESSION_CONFLICT_RESPONSES = {
    status.HTTP_409_CONFLICT: {
        "model": ApiErrorRead,
        "description": "The practice session state conflicts with the requested operation.",
    }
}

EXPLANATION_RESPONSES = {
    status.HTTP_409_CONFLICT: {
        "model": ApiErrorRead,
        "description": "The question has no explanation from a dictionary or the learner.",
    },
    status.HTTP_503_SERVICE_UNAVAILABLE: {
        "model": ApiErrorRead,
        "description": "The language model is unavailable or its reply cannot be used.",
    },
}


def get_practice_store(request: Request) -> PracticeStore:
    """The store create_app wires for this application."""

    return request.app.state.practice_store


def get_llm_provider(request: Request) -> LLMProvider:
    return request.app.state.llm_provider


@router.post(
    "/practice-sessions",
    response_model=PracticeSessionRead,
    status_code=status.HTTP_201_CREATED,
    responses=PRACTICE_SESSION_CONFLICT_RESPONSES,
)
def create_practice_session(
    project_id: str,
    payload: PracticeSessionCreate,
    store: PracticeStore = Depends(get_practice_store),
) -> PracticeSessionRead:
    try:
        details = use_cases.start_practice(
            store,
            project_id,
            mode=payload.mode,
            source_id=payload.source_id,
            question_count=payload.question_count,
            random_seed=payload.random_seed,
            wrong_attempt_ids=payload.wrong_attempt_ids,
            now=utc_now(),
        )
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except ValidationError as exc:
        raise validation_error(str(exc)) from exc
    except PracticeSessionConflict as exc:
        raise _practice_session_conflict_error(exc) from exc
    return _session_read(details)


@router.get("/practice-sessions", response_model=PracticeSessionList)
def list_active_practice_sessions(
    project_id: str,
    store: PracticeStore = Depends(get_practice_store),
) -> PracticeSessionList:
    try:
        sessions = use_cases.list_active_practice(store, project_id)
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    return PracticeSessionList(items=[_summary_read(session) for session in sessions])


@router.get("/practice-sessions/{session_id}", response_model=PracticeSessionRead)
def get_practice_session(
    project_id: str,
    session_id: str,
    store: PracticeStore = Depends(get_practice_store),
) -> PracticeSessionRead:
    try:
        return _session_read(use_cases.view_practice(store, project_id, session_id))
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc


@router.post(
    "/practice-sessions/{session_id}/abandon",
    response_model=PracticeSessionRead,
    responses=PRACTICE_SESSION_CONFLICT_RESPONSES,
)
def abandon_practice_session(
    project_id: str,
    session_id: str,
    store: PracticeStore = Depends(get_practice_store),
) -> PracticeSessionRead:
    try:
        details = use_cases.abandon_practice(store, project_id, session_id, now=utc_now())
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except PracticeSessionConflict as exc:
        raise _practice_session_conflict_error(exc) from exc
    return _session_read(details)


@router.post(
    "/practice-sessions/{session_id}/attempts",
    response_model=PracticeAttemptRead,
    status_code=status.HTTP_201_CREATED,
    responses=PRACTICE_SESSION_CONFLICT_RESPONSES,
)
def record_practice_attempt(
    project_id: str,
    session_id: str,
    payload: PracticeAttemptCreate,
    store: PracticeStore = Depends(get_practice_store),
) -> PracticeAttemptRead:
    try:
        graded = use_cases.answer_question(
            store,
            project_id,
            session_id,
            SubmittedAnswer(
                question_id=payload.question_id,
                selected_answer=payload.selected_answer,
                choice_removed=payload.choice_removed,
            ),
            now=utc_now(),
        )
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except ValidationError as exc:
        raise validation_error(str(exc)) from exc
    except PracticeSessionConflict as exc:
        raise _practice_session_conflict_error(exc) from exc
    return _attempt_read(graded.attempt, graded.review)


@router.get(
    "/practice-sessions/{session_id}/questions/{question_id}/same-passage",
    response_model=SamePassageQuestionRead,
)
def find_same_passage_question(
    project_id: str,
    session_id: str,
    question_id: str,
    store: PracticeStore = Depends(get_practice_store),
) -> SamePassageQuestionRead:
    try:
        found = use_cases.find_same_passage_question(store, project_id, session_id, question_id)
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    return SamePassageQuestionRead(question_id=None if found is None else found.id)


@router.post(
    "/practice-sessions/{session_id}/questions/{question_id}/same-passage",
    response_model=PracticeSessionRead,
    responses=PRACTICE_SESSION_CONFLICT_RESPONSES,
)
def add_same_passage_question(
    project_id: str,
    session_id: str,
    question_id: str,
    store: PracticeStore = Depends(get_practice_store),
) -> PracticeSessionRead:
    try:
        details = use_cases.add_same_passage_question(
            store, project_id, session_id, question_id, now=utc_now()
        )
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except PracticeSessionConflict as exc:
        raise _practice_session_conflict_error(exc) from exc
    return _session_read(details)


@router.get("/wrong-answers", response_model=WrongAnswerList)
def list_wrong_answers(
    project_id: str,
    store: PracticeStore = Depends(get_practice_store),
) -> WrongAnswerList:
    try:
        wrong_answers = use_cases.list_wrong_answers(store, project_id, now=utc_now())
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    return WrongAnswerList(items=[_wrong_answer_read(item) for item in wrong_answers])


@router.get("/wrong-answers/summary", response_model=WrongAnswerSummaryRead)
def summarize_wrong_answers(
    project_id: str,
    store: PracticeStore = Depends(get_practice_store),
) -> WrongAnswerSummaryRead:
    try:
        summary = use_cases.review_wrong_answers(store, project_id, now=utc_now())
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    return _summary_of_wrong_answers(summary)


@router.post(
    "/wrong-answers/{attempt_id}/explanation",
    response_model=WrongAnswerExplanationRead,
    responses=EXPLANATION_RESPONSES,
)
def explain_wrong_answer(
    project_id: str,
    attempt_id: str,
    payload: WrongAnswerExplanationRequest,
    store: PracticeStore = Depends(get_practice_store),
    llm_provider: LLMProvider = Depends(get_llm_provider),
) -> WrongAnswerExplanationRead:
    try:
        explanation = use_cases.request_explanation(
            store, llm_provider, project_id, attempt_id, language=payload.language
        )
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    except ExplanationRefused as exc:
        raise api_error(status.HTTP_409_CONFLICT, exc.code, exc.message) from exc
    except LanguageModelUnavailable as exc:
        raise api_error(
            status.HTTP_503_SERVICE_UNAVAILABLE, "provider_unavailable", str(exc)
        ) from exc
    return _explanation_read(explanation)


@router.post(
    "/practice-questions/{question_id}/regrade",
    response_model=QuestionRegradeRead,
)
def regrade_practice_question(
    project_id: str,
    question_id: str,
    store: PracticeStore = Depends(get_practice_store),
) -> QuestionRegradeRead:
    try:
        result = use_cases.regrade_question(store, project_id, question_id)
    except NotFoundError as exc:
        raise not_found_error(str(exc)) from exc
    return _regrade_read(result)


def _practice_session_conflict_error(exc: PracticeSessionConflict) -> HTTPException:
    details = (
        {"active_session": _summary_read(exc.active_session).model_dump(mode="json")}
        if exc.active_session is not None
        else None
    )
    return api_error(status.HTTP_409_CONFLICT, exc.code, exc.message, details)


def _summary_read(session: PracticeSession) -> PracticeSessionSummaryRead:
    return PracticeSessionSummaryRead(
        id=session.id,
        project_id=session.project_id,
        mode=session.mode,
        source_id=session.source_id,
        status=session.status,
        created_at=session.created_at,
    )


def _session_read(details: PracticeSessionDetails) -> PracticeSessionRead:
    session = details.session
    return PracticeSessionRead(
        id=session.id,
        project_id=session.project_id,
        question_ids=list(session.question_ids),
        questions=[_question_read(question) for question in session.questions],
        mode=session.mode,
        source_id=session.source_id,
        question_count=session.requested_question_count,
        random_seed=session.random_seed,
        status=session.status,
        created_at=session.created_at,
        completed_at=session.completed_at,
        abandoned_at=session.abandoned_at,
        attempts=[
            _attempt_read(attempt, details.reviews.get(attempt.id)) for attempt in details.attempts
        ],
    )


def _question_read(question: PracticeQuestion) -> PracticeSessionQuestionRead:
    return PracticeSessionQuestionRead(
        id=question.id,
        question=question.question,
        choices=list(question.choices),
        answer=question.correct_answer,
        rationale=question.rationale,
        rationale_origin=question.rationale_origin,
        citation_page=question.citation_page,
        source_excerpt=question.source_excerpt,
        source_id=question.source_id,
        answer_key_source=question.answer_key_source,
        citation_start_ms=question.citation_start_ms,
        citation_end_ms=question.citation_end_ms,
    )


def _attempt_read(attempt: PracticeAttempt, review: ReviewedAnswer | None) -> PracticeAttemptRead:
    return PracticeAttemptRead(
        id=attempt.id,
        session_id=attempt.session_id,
        project_id=attempt.project_id,
        question_id=attempt.question_id,
        selected_answer=attempt.selected_answer,
        is_correct=attempt.is_correct,
        created_at=attempt.created_at,
        choice_removed=attempt.choice_removed,
        review=None if review is None else _review_read(review),
    )


def _review_read(review: ReviewedAnswer) -> ReviewedAnswerRead:
    return ReviewedAnswerRead(
        effect=review.effect,
        review_days_done=review.days_done,
        next_review_on=review.next_day,
        is_due=review.is_due,
        last_miss_attempt_id=review.last_miss.id,
        last_miss_answer=review.last_miss.selected_answer,
    )


def _wrong_answer_read(wrong_answer: WrongAnswer) -> WrongAnswerRead:
    return WrongAnswerRead(
        attempt_id=wrong_answer.attempt_id,
        session_id=wrong_answer.session_id,
        question_id=wrong_answer.question_id,
        question=wrong_answer.question,
        selected_answer=wrong_answer.selected_answer,
        correct_answer=wrong_answer.correct_answer,
        rationale=wrong_answer.rationale,
        rationale_origin=wrong_answer.rationale_origin,
        citation_page=wrong_answer.citation_page,
        source_excerpt=wrong_answer.source_excerpt,
        source_id=wrong_answer.source_id,
        created_at=wrong_answer.created_at,
        answer_key_source=wrong_answer.answer_key_source,
        miss_count=wrong_answer.miss_count,
        review_days_done=wrong_answer.review_days_done,
        next_review_on=wrong_answer.next_review_on,
        is_due=wrong_answer.is_due,
        citation_start_ms=wrong_answer.citation_start_ms,
        citation_end_ms=wrong_answer.citation_end_ms,
    )


def _summary_of_wrong_answers(summary: WrongAnswerSummary) -> WrongAnswerSummaryRead:
    return WrongAnswerSummaryRead(
        current_wrong_count=summary.current_wrong_count,
        cleared_count=summary.cleared_count,
        last_wrong_date=summary.last_wrong_date,
        repeated_misses=[
            WrongAnswerRepeatedMissRead(
                question_id=miss.question_id,
                question=miss.question,
                source_id=miss.source_id,
                citation_page=miss.citation_page,
                source_excerpt=miss.source_excerpt,
                miss_count=miss.miss_count,
                last_wrong_at=miss.last_wrong_at,
                citation_start_ms=miss.citation_start_ms,
                citation_end_ms=miss.citation_end_ms,
            )
            for miss in summary.repeated_misses
        ],
        clusters=[
            WrongAnswerClusterRead(
                source_id=cluster.source_id,
                citation_page=cluster.citation_page,
                current_wrong_count=cluster.current_wrong_count,
                cleared_count=cluster.cleared_count,
                last_wrong_at=cluster.last_wrong_at,
            )
            for cluster in summary.clusters
        ],
    )


def _regrade_read(result: QuestionRegrade) -> QuestionRegradeRead:
    return QuestionRegradeRead(
        question_id=result.question_id,
        regraded_attempts=result.regraded_attempts,
        latest_attempt_wrong=result.latest_attempt_wrong,
    )


def _explanation_read(explanation: WrongAnswerExplanation) -> WrongAnswerExplanationRead:
    return WrongAnswerExplanationRead(
        attempt_id=explanation.attempt_id,
        clue=explanation.clue,
        why_correct=explanation.why_correct,
        check_next_time=explanation.check_next_time,
        provider=explanation.provider,
        model=explanation.model,
    )
