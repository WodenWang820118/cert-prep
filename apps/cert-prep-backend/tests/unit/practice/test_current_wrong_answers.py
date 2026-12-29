"""The list of mistakes, computed from the answer history of a project."""

from __future__ import annotations

from datetime import date, datetime

from cert_prep_backend.practice.domain import (
    AnswerLook,
    AnsweredQuestion,
    LearnerCalendar,
    PracticeAttempt,
    PracticeQuestion,
    current_wrong_answers,
)

CALENDAR = LearnerCalendar(
    today=date(2027, 3, 20), day_of=lambda moment: datetime.fromisoformat(moment).date()
)


def _answered(attempt_id: str, question_id: str, *, correct: bool, at: str) -> AnsweredQuestion:
    return AnsweredQuestion(
        attempt=PracticeAttempt(
            id=attempt_id,
            session_id="session-1",
            project_id="project-1",
            question_id=question_id,
            selected_answer="Right" if correct else "Wrong",
            is_correct=correct,
            created_at=at,
            choice_removed=False,
        ),
        question=PracticeQuestion(
            id=question_id,
            question=f"{question_id}?",
            choices=("Right", "Wrong"),
            correct_answer="Right",
            citation_page=1,
            source_id="source-1",
        ),
    )


def test_an_empty_history_has_nothing_to_review() -> None:
    assert current_wrong_answers([], [], CALENDAR) == ()


def test_the_list_has_each_mistake_once_with_its_last_miss_and_no_cleared_one() -> None:
    # Newest first, as the repository returns the history.
    history = [
        _answered("a8", "cleared", correct=True, at="2027-03-14"),
        _answered("a7", "cleared", correct=True, at="2027-03-07"),
        _answered("a6", "repeated", correct=True, at="2027-03-06"),
        _answered("a5", "cleared", correct=True, at="2027-03-04"),
        _answered("a4", "repeated", correct=False, at="2027-03-04"),
        _answered("a3", "cleared", correct=False, at="2027-03-03"),
        _answered("a2", "repeated", correct=False, at="2027-03-02"),
        _answered("a1", "never-wrong", correct=True, at="2027-03-01"),
    ]

    (mistake,) = current_wrong_answers(history, [], CALENDAR)

    assert (mistake.question_id, mistake.attempt_id, mistake.miss_count) == ("repeated", "a4", 2)
    assert (mistake.review_days_done, mistake.next_review_on) == (1, date(2027, 3, 9))


def test_a_look_at_the_answer_moves_its_own_question_alone() -> None:
    history = [
        _answered("a2", "looked-at", correct=False, at="2027-03-10"),
        _answered("a1", "other", correct=False, at="2027-03-10"),
    ]
    looks = [AnswerLook(question, "2027-03-20") for question in ("looked-at", "never-wrong")]

    mistakes = current_wrong_answers(history, looks, CALENDAR)

    assert [(item.question_id, item.next_review_on, item.is_due) for item in mistakes] == [
        ("looked-at", date(2027, 3, 21), False),
        ("other", date(2027, 3, 11), True),
    ]
