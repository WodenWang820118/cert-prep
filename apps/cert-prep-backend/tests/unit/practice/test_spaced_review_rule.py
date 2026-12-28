"""A mistake leaves after right answers on three days, 1, 3 and 7 days apart."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

from cert_prep_backend.practice.domain import (
    PracticeAttempt,
    ReviewedAnswer,
    SpacedReview,
    review_after,
    reviewed_answers,
)

UTC = timezone.utc
TAIPEI = timezone(timedelta(hours=8))
NEW_YORK = timezone(timedelta(hours=-5))


def _day_in(zone: timezone):
    return lambda moment: datetime.fromisoformat(moment).astimezone(zone).date()


def _attempt(moment: str, correct: bool, choice_removed: bool | None) -> PracticeAttempt:
    return PracticeAttempt(
        id=moment,
        session_id="session",
        project_id="project",
        question_id="question",
        selected_answer="Right" if correct else "Wrong",
        is_correct=correct,
        created_at=moment if "T" in moment else f"{moment}T12:00:00+00:00",
        choice_removed=choice_removed,
    )


def _wrong(moment: str, *, choice_removed: bool | None = False) -> PracticeAttempt:
    return _attempt(moment, False, choice_removed)


def _right(moment: str, *, choice_removed: bool | None = False) -> PracticeAttempt:
    return _attempt(moment, True, choice_removed)


def _review(*attempts: PracticeAttempt, zone: timezone = UTC) -> SpacedReview | None:
    return review_after(attempts, _day_in(zone))


def _state(review: SpacedReview | None) -> tuple[int, str] | None:
    return None if review is None else (review.days_done, review.due_on.isoformat())


def test_a_question_without_a_wrong_answer_is_no_mistake() -> None:
    assert _review() is None
    assert _review(_right("2027-03-01"), _right("2027-03-05")) is None


def test_a_mistake_is_due_the_next_day() -> None:
    review = _review(_wrong("2027-03-01"))

    assert review is not None
    assert _state(review) == (0, "2027-03-02")
    assert review.is_due(date(2027, 3, 1)) is False
    assert review.is_due(date(2027, 3, 2)) is True


def test_a_right_answer_on_the_day_of_the_mistake_does_not_count() -> None:
    review = _review(_wrong("2027-03-01T08:00:00+00:00"), _right("2027-03-01T23:59:59+00:00"))

    assert _state(review) == (0, "2027-03-02")


def test_right_answers_after_1_3_and_7_days_clear_the_mistake() -> None:
    mistake = _wrong("2027-03-01")
    first, second, third = _right("2027-03-02"), _right("2027-03-05"), _right("2027-03-12")

    assert _state(_review(mistake, first)) == (1, "2027-03-05")
    assert _state(_review(mistake, first, second)) == (2, "2027-03-12")
    assert _review(mistake, first, second, third) is None


def test_the_next_day_counts_from_the_answer_and_not_from_the_day_it_was_due() -> None:
    assert _state(_review(_wrong("2027-03-01"), _right("2027-03-20"))) == (1, "2027-03-23")


@pytest.mark.parametrize("early", ["2027-03-03", "2027-03-04T23:59:59+00:00"])
def test_a_right_answer_before_the_day_does_not_count_and_does_no_harm(early: str) -> None:
    mistake, first = _wrong("2027-03-01"), _right("2027-03-02")

    assert _state(_review(mistake, first, _right(early))) == (1, "2027-03-05")
    assert _state(_review(mistake, first, _right(early), _right("2027-03-05"))) == (2, "2027-03-12")


def test_a_wrong_answer_starts_over() -> None:
    review = _review(
        _wrong("2027-03-01"), _right("2027-03-02"), _right("2027-03-05"), _wrong("2027-03-06")
    )

    assert _state(review) == (0, "2027-03-07")
    assert review is not None and review.miss_count == 2


def test_a_wrong_answer_after_a_cleared_mistake_is_a_mistake_again() -> None:
    cleared = [_wrong("2027-03-01"), _right("2027-03-02"), _right("2027-03-05"), _right("2027-03-12")]

    review = _review(*cleared, _wrong("2027-04-01"))

    assert _state(review) == (0, "2027-04-02")
    assert review is not None and review.miss_count == 2


def test_a_right_answer_with_a_choice_removed_does_not_count_but_a_wrong_one_starts_over() -> None:
    mistake, first = _wrong("2027-03-01"), _right("2027-03-02")

    assert _state(_review(mistake, _right("2027-03-02", choice_removed=True))) == (0, "2027-03-02")
    assert _state(_review(mistake, first, _wrong("2027-03-05", choice_removed=True))) == (0, "2027-03-06")


def test_several_answers_on_one_day_count_once_at_most() -> None:
    mistake = _wrong("2027-03-01")
    morning, noon = _right("2027-03-02T08:00:00+00:00"), _right("2027-03-02T12:00:00+00:00")

    assert _state(_review(mistake, morning, noon)) == (1, "2027-03-05")
    # With help first and then without: the second answer counts.
    helped = _right("2027-03-02T08:00:00+00:00", choice_removed=True)
    assert _state(_review(mistake, helped, noon)) == (1, "2027-03-05")
    # Wrong at first: the right answer later on the same day is too early.
    missed = _wrong("2027-03-02T08:00:00+00:00")
    assert _state(_review(mistake, missed, noon)) == (0, "2027-03-03")
    # Right at first and wrong later: the wrong answer starts over.
    evening = _wrong("2027-03-02T20:00:00+00:00")
    assert _state(_review(mistake, morning, evening)) == (0, "2027-03-03")


def test_the_day_changes_at_the_learners_midnight() -> None:
    mistake = _wrong("2027-03-01T23:50:00+08:00")
    after_midnight = _right("2027-03-02T00:10:00+08:00")

    assert _state(_review(mistake, after_midnight, zone=TAIPEI)) == (1, "2027-03-05")
    # A service that knew only UTC would see one day, 1 March.
    assert _state(_review(mistake, after_midnight, zone=UTC)) == (0, "2027-03-02")


def test_the_day_does_not_change_at_midnight_in_utc() -> None:
    mistake = _wrong("2027-03-01T23:50:00+00:00")
    twenty_minutes_later = _right("2027-03-02T00:10:00+00:00")

    # 07:50 and 08:10 on the same morning in Taipei.
    assert _state(_review(mistake, twenty_minutes_later, zone=TAIPEI)) == (0, "2027-03-03")


def test_a_change_of_the_time_zone_reads_every_day_again_in_the_new_zone() -> None:
    history = [_wrong("2027-03-01T20:00:00+08:00"), _right("2027-03-02T09:00:00+08:00")]

    assert _state(_review(*history, zone=TAIPEI)) == (1, "2027-03-05")
    # In New York the same moments are 07:00 and 20:00 on 1 March.
    assert _state(_review(*history, zone=NEW_YORK)) == (0, "2027-03-02")


def test_a_clock_that_was_ahead_does_not_hide_a_mistake_for_years() -> None:
    review = _review(_wrong("2031-01-01"))
    today = date(2027, 3, 1)

    assert review is not None
    assert review.is_due(today) is True
    assert review.next_day(today) == today
    # The next answers follow the right clock.
    assert _state(_review(_wrong("2031-01-01"), _right("2027-03-01"))) == (1, "2027-03-04")


def test_the_next_day_is_the_day_it_is_due_also_when_that_has_passed() -> None:
    review = _review(_wrong("2027-03-01"))

    assert review is not None
    assert review.next_day(date(2027, 3, 1)) == date(2027, 3, 2)
    assert review.next_day(date(2027, 3, 20)) == date(2027, 3, 2)


def test_a_right_answer_from_before_reviews_were_spaced_cleared_the_mistake_at_once() -> None:
    old_wrong = _wrong("2026-12-01", choice_removed=None)
    old_right = _right("2026-12-01", choice_removed=None)

    assert _review(old_wrong, old_right) is None
    # Still a mistake then, and reviewed by the new rule since.
    assert _state(_review(old_wrong, _right("2027-03-01"))) == (1, "2027-03-04")
    # Cleared then, and missed again since.
    assert _state(_review(old_wrong, old_right, _wrong("2027-03-01"))) == (0, "2027-03-02")


def _effects(*attempts: PracticeAttempt, zone: timezone = UTC) -> list[tuple | None]:
    """For each attempt: its effect, the days done, the next day and whether it is still due."""

    reviewed = reviewed_answers(attempts, _day_in(zone))
    return [_effect(reviewed.get(attempt.id)) for attempt in attempts]


def _effect(answer: ReviewedAnswer | None) -> tuple | None:
    if answer is None:
        return None
    next_day = None if answer.next_day is None else answer.next_day.isoformat()
    return (answer.effect.value, answer.days_done, next_day, answer.is_due)


def test_every_answer_says_what_it_did_to_the_review() -> None:
    assert _effects(
        _right("2027-02-28"),
        _wrong("2027-03-01T08:00:00+00:00"),
        _right("2027-03-01T09:00:00+00:00"),
        _right("2027-03-02"),
        _wrong("2027-03-05"),
        _right("2027-03-06"),
        _right("2027-03-09"),
        _right("2027-03-16"),
        _right("2027-03-17"),
        _wrong("2027-03-18"),
    ) == [
        None,
        ("new_mistake", 0, "2027-03-02", False),
        ("not_due", 0, "2027-03-02", False),
        ("counted", 1, "2027-03-05", False),
        ("started_over", 0, "2027-03-06", False),
        ("counted", 1, "2027-03-09", False),
        ("counted", 2, "2027-03-16", False),
        ("cleared", 3, None, False),
        None,
        ("new_mistake", 0, "2027-03-19", False),
    ]


def test_a_right_answer_with_a_choice_removed_leaves_the_question_due() -> None:
    mistake = _wrong("2027-03-01")

    # On the first day it is not due yet; from the next one it stays due, with its own day.
    assert _effects(
        mistake,
        _right("2027-03-01T20:00:00+00:00", choice_removed=True),
        _right("2027-03-04", choice_removed=True),
    )[1:] == [
        ("choice_removed", 0, "2027-03-02", False),
        ("choice_removed", 0, "2027-03-02", True),
    ]


def test_an_answer_names_the_last_wrong_one_up_to_it() -> None:
    first, second = _wrong("2027-03-01"), _wrong("2027-03-03")
    between, after = _right("2027-03-02"), _right("2027-03-04")

    reviewed = reviewed_answers([first, between, second, after], _day_in(UTC))

    assert {attempt_id: answer.last_miss for attempt_id, answer in reviewed.items()} == {
        first.id: first,
        between.id: first,
        second.id: second,
        after.id: second,
    }


def test_an_old_right_answer_cleared_its_mistake() -> None:
    assert _effects(
        _wrong("2026-12-01", choice_removed=None), _right("2026-12-02", choice_removed=None)
    ) == [("new_mistake", 0, "2026-12-02", False), ("cleared", 3, None, False)]
