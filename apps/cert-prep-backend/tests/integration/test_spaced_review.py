"""Spaced review through the API: the list with its days, and one more from the same passage."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import os
import subprocess
import sys
from unittest.mock import patch

from fastapi.testclient import TestClient
import pytest

from cert_prep_backend.practice.api import router as practice_router
from cert_prep_backend.practice.application.learner_calendar import local_day
from practice_test_support import (
    _answer,
    _create_manual_question,
    _create_project,
    _upload_source,
)

MISSED = datetime(2027, 3, 1, 12, tzinfo=timezone.utc)
RIGHT, WRONG = "Use least privilege", "Allow unrestricted access"


class Learner:
    """One project with questions on one page, and a clock that moves by days."""

    def __init__(self, client: TestClient, headers: dict[str, str]) -> None:
        self.client, self.headers = client, headers
        self.project = _create_project(client, headers)
        self.source = _upload_source(client, headers, self.project)

    def question(self, text: str, **fields) -> str:
        return _create_manual_question(
            self.client, self.headers, self.project, self.source, question=text, **fields
        )["id"]

    def practise(self, **body) -> dict:
        response = self.client.post(
            f"/projects/{self.project}/practice-sessions",
            headers=self.headers,
            json=body or {"question_count": 100},
        )
        assert response.status_code == 201, response.text
        return response.json()

    def answer(self, session: dict, question: str, selected: str, *, days: int = 0, **options) -> dict:
        at = MISSED + timedelta(days=days)
        return _answer(
            self.client, self.headers, self.project, session["id"], question, selected, at=at, **options
        )

    def mistakes(self, *, days: int) -> list[dict]:
        moment = (MISSED + timedelta(days=days)).isoformat()
        with patch.object(practice_router, "utc_now", lambda: moment):
            response = self.client.get(
                f"/projects/{self.project}/wrong-answers", headers=self.headers
            )
        assert response.status_code == 200, response.text
        return response.json()["items"]

    def look(self, attempt: str, *, days: int, status: int = 200) -> dict:
        moment = (MISSED + timedelta(days=days)).isoformat()
        with patch.object(practice_router, "utc_now", lambda: moment):
            response = self.client.post(
                f"/projects/{self.project}/wrong-answers/{attempt}/show-correct-answer",
                headers=self.headers,
            )
        assert response.status_code == status, response.text
        return response.json()

    def same_passage(self, method: str, session: dict, question: str):
        return self.client.request(
            method,
            f"/projects/{self.project}/practice-sessions/{session['id']}"
            f"/questions/{question}/same-passage",
            headers=self.headers,
        )


@pytest.fixture
def learner(client: TestClient, auth_headers) -> Learner:
    return Learner(client, auth_headers)


def _day(days: int) -> str:
    return (local_day(MISSED.isoformat()) + timedelta(days=days)).isoformat()


def _review(mistake: dict) -> tuple:
    return tuple(
        mistake[field] for field in ("review_days_done", "next_review_on", "is_due", "miss_count")
    )


def test_the_list_shows_every_date_until_the_third_right_answer(learner: Learner) -> None:
    question = learner.question("Which access model?")
    session = learner.practise()
    learner.answer(session, question, WRONG, days=-1)
    missed = learner.answer(session, question, WRONG)
    assert missed["choice_removed"] is False

    (mistake,) = learner.mistakes(days=0)
    assert (mistake["attempt_id"], mistake["selected_answer"]) == (missed["id"], WRONG)
    assert _review(mistake) == (0, _day(1), False, 2)

    learner.answer(session, question, RIGHT)
    assert _review(learner.mistakes(days=1)[0]) == (0, _day(1), True, 2)

    helped = learner.answer(session, question, RIGHT, days=1, choice_removed=True)
    assert (helped["is_correct"], helped["choice_removed"]) == (True, True)
    # Its grade showed the answer, so the question waits for the next day.
    assert _review(learner.mistakes(days=1)[0]) == (0, _day(2), False, 2)

    learner.answer(session, question, RIGHT, days=2)
    assert _review(learner.mistakes(days=4)[0]) == (1, _day(5), False, 2)
    learner.answer(session, question, RIGHT, days=5)
    # The mistake keeps what was chosen last and its attempt, also overdue.
    (mistake,) = learner.mistakes(days=30)
    assert (mistake["attempt_id"], mistake["selected_answer"]) == (missed["id"], WRONG)
    assert _review(mistake) == (2, _day(12), True, 2)

    learner.answer(session, question, RIGHT, days=12)
    assert learner.mistakes(days=12) == []


def test_an_answer_and_later_its_session_say_what_the_answer_did(learner: Learner) -> None:
    question, other = learner.question("Which access model?"), learner.question("Never missed?")
    first = learner.practise()
    missed = learner.answer(first, question, WRONG)
    unmarked = learner.answer(first, other, RIGHT)
    assert unmarked["review"] is None
    assert missed["review"] == {
        "effect": "new_mistake",
        "review_days_done": 0,
        "next_review_on": _day(1),
        "last_miss_attempt_id": missed["id"],
        "last_miss_answer": WRONG,
    }

    session = learner.practise(mode="review_retry", wrong_attempt_ids=[missed["id"]])
    helped = learner.answer(session, question, RIGHT, days=1, choice_removed=True)
    seen = learner.answer(session, question, RIGHT, days=1)
    counted = learner.answer(session, question, RIGHT, days=2)
    not_that_day = {**missed["review"], "next_review_on": _day(2)}
    assert helped["review"] == {**not_that_day, "effect": "choice_removed"}
    assert seen["review"] == {**not_that_day, "effect": "answer_seen"}
    assert counted["review"] == {
        **missed["review"],
        "effect": "counted",
        "review_days_done": 1,
        "next_review_on": _day(5),
    }

    learner.answer(session, question, RIGHT, days=5)
    cleared = learner.answer(session, question, RIGHT, days=12)
    assert (cleared["review"]["effect"], cleared["review"]["next_review_on"]) == ("cleared", None)

    def attempts_of(asked: dict) -> dict[str, dict]:
        read = learner.client.get(
            f"/projects/{learner.project}/practice-sessions/{asked['id']}", headers=learner.headers
        )
        return {attempt["id"]: attempt for attempt in read.json()["attempts"]}

    # What an answer did stays the same whatever came after it.
    assert attempts_of(first) == {answer["id"]: answer for answer in (missed, unmarked)}
    of_review = attempts_of(session)
    answers = [helped, seen, counted, cleared]
    assert [of_review[answer["id"]] for answer in answers] == answers


def test_a_look_at_the_answer_takes_the_question_out_of_that_day(learner: Learner) -> None:
    question, other = learner.question("Which access model?"), learner.question("Other?")
    session = learner.practise()
    missed = learner.answer(session, question, WRONG)
    learner.answer(session, other, WRONG)

    seen = learner.look(missed["id"], days=1)

    assert (seen["question_id"], seen["correct_answer"]) == (question, RIGHT)
    assert _review(seen) == (0, _day(2), False, 1)
    # The list says the same, looking again changes nothing, and the other question is due.
    assert learner.look(missed["id"], days=1) == seen
    listed = {item["question_id"]: item for item in learner.mistakes(days=1)}
    assert listed[question] == seen
    assert _review(listed[other]) == (0, _day(1), True, 1)

    answer = learner.answer(session, question, RIGHT, days=1)
    assert (answer["review"]["effect"], answer["review"]["next_review_on"]) == ("answer_seen", _day(2))
    (next_day,) = [item for item in learner.mistakes(days=2) if item["question_id"] == question]
    assert _review(next_day) == (0, _day(2), True, 1)
    counted = learner.answer(session, question, RIGHT, days=2)
    assert (counted["review"]["effect"], counted["review"]["next_review_on"]) == ("counted", _day(5))

    # A look at a question that is not due yet leaves it its day.
    assert _review(learner.look(missed["id"], days=3)) == (1, _day(5), False, 1)
    # A later look, on the day it was answered or after, changes no answer from before it.
    read = learner.client.get(
        f"/projects/{learner.project}/practice-sessions/{session['id']}", headers=learner.headers
    ).json()["attempts"]
    assert {item["id"]: item for item in read}[counted["id"]] == counted


def test_a_look_is_kept_for_its_question_when_that_is_missed_again(learner: Learner) -> None:
    question = learner.question("Which access model?")
    session = learner.practise()
    first = learner.answer(session, question, WRONG)
    learner.look(first["id"], days=1)
    again = learner.answer(session, question, WRONG, days=1)
    assert again["review"]["effect"] == "started_over"

    # A page that still knows the former attempt gets the mistake as it is now.
    seen = learner.look(first["id"], days=4)

    assert seen["attempt_id"] == again["id"]
    assert _review(seen) == (0, _day(5), False, 2)


def test_only_a_present_mistake_of_the_project_can_be_looked_at(learner: Learner) -> None:
    question = learner.question("Which access model?")
    session = learner.practise()
    missed = learner.answer(session, question, WRONG)
    right = learner.answer(session, question, RIGHT, days=1)

    for attempt in (right["id"], "missing"):
        assert learner.look(attempt, days=1, status=404)["code"] == "not_found"
    foreign = learner.client.post(
        f"/projects/{_create_project(learner.client, learner.headers)}"
        f"/wrong-answers/{missed['id']}/show-correct-answer",
        headers=learner.headers,
    )
    assert foreign.status_code == 404
    for days in (4, 11):
        learner.answer(session, question, RIGHT, days=days)
    learner.look(missed["id"], days=11, status=404)
    # A refused look leaves nothing behind.
    with learner.client.app.state.database.connect() as connection:
        assert connection.execute("SELECT * FROM practice_answer_looks").fetchall() == []


@pytest.mark.parametrize("gone", ["questions", "projects"])
def test_a_look_goes_with_its_question_and_its_project(learner: Learner, gone: str) -> None:
    question = learner.question("Which access model?")
    missed = learner.answer(learner.practise(), question, WRONG)
    learner.look(missed["id"], days=1)

    with learner.client.app.state.database.connect() as connection:
        assert connection.execute("SELECT count(*) FROM practice_answer_looks").fetchone()[0] == 1
        connection.execute(f"DELETE FROM {gone}")
        assert connection.execute("SELECT count(*) FROM practice_answer_looks").fetchone()[0] == 0


def test_attempts_are_read_in_the_order_they_were_made_and_not_by_the_clock(learner: Learner) -> None:
    question = learner.question("Which access model?")
    session = learner.practise()
    # The clock was a year ahead, and is put back before the next answer.
    learner.answer(session, question, WRONG, days=365)

    assert _review(learner.mistakes(days=0)[0]) == (0, _day(0), True, 1)
    learner.answer(session, question, RIGHT)
    assert _review(learner.mistakes(days=0)[0]) == (1, _day(3), False, 1)


def test_a_review_asks_the_due_mistakes_unless_told_which(learner: Learner) -> None:
    first, second, third = (learner.question(f"{name}?") for name in ("First", "Second", "Third"))
    session = learner.practise()
    missed = {
        question: learner.answer(session, question, WRONG)["id"]
        for question in (first, second, third)
    }
    learner.answer(session, first, RIGHT, days=1)
    learner.look(missed[third], days=2)

    def review(**body) -> dict:
        moment = (MISSED + timedelta(days=2)).isoformat()
        with patch.object(practice_router, "utc_now", lambda: moment):
            started = learner.practise(mode="review_retry", **body)
        learner.client.post(
            f"/projects/{learner.project}/practice-sessions/{started['id']}/abandon",
            headers=learner.headers,
        )
        return started

    due = review()
    assert (due["question_ids"], due["question_count"]) == ([second], 1)
    # A list takes any present mistake, in its own order.
    asked = review(wrong_attempt_ids=[missed[third], missed[first]])
    assert asked["question_ids"] == [third, first]


def test_a_review_without_a_due_mistake_is_refused(learner: Learner) -> None:
    question = learner.question("Which access model?")
    learner.answer(learner.practise(), question, WRONG)

    with patch.object(practice_router, "utc_now", lambda: MISSED.isoformat()):
        refused = learner.client.post(
            f"/projects/{learner.project}/practice-sessions",
            headers=learner.headers,
            json={"mode": "review_retry"},
        )

    assert refused.status_code == 422
    assert refused.json() == {
        "code": "validation_error",
        "message": "No wrong answers are due for review.",
    }


def test_one_more_from_the_same_passage_is_asked_next_in_the_same_session(learner: Learner) -> None:
    missed, other = learner.question("Missed?"), learner.question("Other mistake?")
    seen, fresh = learner.question("Seen lately?", source_order=1), learner.question("Fresh?", source_order=9)
    learner.question("On another page?", citation_page=7)
    learner.question("Without an answer?", answer=None)
    session = learner.practise()
    for question in (missed, other):
        learner.answer(session, question, WRONG)
    learner.answer(session, seen, RIGHT)
    learner.client.post(
        f"/projects/{learner.project}/practice-sessions/{session['id']}/abandon",
        headers=learner.headers,
    )
    ids = {item["question_id"]: item["attempt_id"] for item in learner.mistakes(days=1)}
    review = learner.practise(mode="review_retry", wrong_attempt_ids=[ids[missed], ids[other]])
    assert review["question_ids"] == [missed, other]

    found = learner.same_passage("GET", review, missed)
    assert (found.status_code, found.json()) == (
        200,
        {"question_id": fresh, "has_same_passage": False},
    )
    added = learner.same_passage("POST", review, missed)

    assert added.status_code == 200
    assert added.json()["question_ids"] == [missed, fresh, other]
    assert [question["id"] for question in added.json()["questions"]] == [missed, fresh, other]
    learner.answer(added.json(), fresh, RIGHT, days=1)
    # The next one is the question answered longest ago, and then there is none.
    assert learner.same_passage("GET", review, missed).json() == {
        "question_id": seen,
        "has_same_passage": False,
    }
    assert learner.same_passage("POST", review, missed).json()["question_ids"] == [
        missed, seen, fresh, other,
    ]
    assert learner.same_passage("GET", review, missed).json() == {
        "question_id": None,
        "has_same_passage": False,
    }
    unchanged = learner.same_passage("POST", review, missed)
    assert unchanged.status_code == 200
    assert unchanged.json()["question_ids"] == [missed, seen, fresh, other]
    with learner.client.app.state.database.connect() as connection:
        stored = connection.execute(
            """SELECT question_id, question_order FROM practice_session_questions
               WHERE session_id = ? ORDER BY question_order""",
            (review["id"],),
        ).fetchall()
    assert [tuple(row) for row in stored] == [(missed, 0), (seen, 1), (fresh, 2), (other, 3)]


def test_one_more_question_says_whether_it_is_about_the_same_passage(learner: Learner) -> None:
    missed = learner.question("Missed?", passage="The text.")
    session = learner.practise()
    next_page = learner.question("On the next page?", citation_page=7, passage="The text.")
    same_page = learner.question("Another text?", passage="Another text.")
    learner.answer(session, missed, WRONG)

    assert learner.same_passage("GET", session, missed).json() == {
        "question_id": next_page,
        "has_same_passage": True,
    }
    learner.same_passage("POST", session, missed)
    assert learner.same_passage("GET", session, missed).json() == {
        "question_id": same_page,
        "has_same_passage": False,
    }


def test_one_more_question_opens_a_completed_session_again(learner: Learner) -> None:
    missed = learner.question("Missed?")
    session = learner.practise()
    learner.question("Another?")
    learner.answer(session, missed, WRONG)
    path = f"/projects/{learner.project}/practice-sessions/{session['id']}"
    assert learner.client.get(path, headers=learner.headers).json()["status"] == "completed"

    added = learner.same_passage("POST", session, missed).json()

    assert (added["status"], added["completed_at"]) == ("active", None)
    learner.answer(session, added["question_ids"][1], RIGHT)
    assert learner.client.get(path, headers=learner.headers).json()["status"] == "completed"


def test_one_more_question_does_not_make_a_second_active_session(learner: Learner) -> None:
    missed = learner.question("Missed?")
    session = learner.practise()
    learner.question("Another?")
    learner.answer(session, missed, WRONG)
    active = learner.practise()

    refused = learner.same_passage("POST", session, missed)

    assert refused.status_code == 409
    assert refused.json()["code"] == "active_session_exists"
    assert refused.json()["details"]["active_session"]["id"] == active["id"]


def test_one_more_question_needs_an_open_session_that_asks_the_first(learner: Learner) -> None:
    missed = learner.question("Missed?")
    session = learner.practise()
    later = learner.question("Another?")

    assert learner.same_passage("GET", session, later).status_code == 404
    assert learner.same_passage("GET", {"id": "missing"}, missed).status_code == 404
    learner.client.post(
        f"/projects/{learner.project}/practice-sessions/{session['id']}/abandon",
        headers=learner.headers,
    )
    refused = learner.same_passage("POST", session, missed)
    assert (refused.status_code, refused.json()["code"]) == (409, "practice_session_abandoned")


@pytest.mark.parametrize(
    ("zone", "day"),
    [("CST-8", "2027-03-02"), ("UTC0", "2027-03-01"), ("EST5", "2027-03-01")],
)
def test_the_day_is_the_one_of_the_computers_time_zone(zone: str, day: str) -> None:
    # A program reads the time zone when it starts, so each zone needs one of its own.
    script = (
        "from cert_prep_backend.practice.application.learner_calendar import local_day;"
        "print(local_day('2027-03-01T18:00:00+00:00'))"
    )

    printed = subprocess.run(
        [sys.executable, "-c", script],
        env={**os.environ, "TZ": zone, "PYTHONPATH": os.pathsep.join(filter(None, sys.path))},
        capture_output=True,
        text=True,
        check=True,
    )

    assert printed.stdout.strip() == day


def test_a_moment_without_a_time_zone_is_in_utc() -> None:
    assert local_day("2027-03-01T18:00:00") == local_day("2027-03-01T18:00:00Z")
    assert isinstance(local_day("2027-03-01T18:00:00Z"), date)
