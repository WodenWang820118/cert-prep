"""Practice and review cite a recording question by its time range, a page question by its page."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings
from cert_prep_backend.platform.database import Database
from conftest import AUTH_TOKEN, minimal_audio
from practice_test_support import _create_manual_question, _create_project, _upload_source
from test_capture_workbench_pipeline import DeterministicAudioCaptureRuntime, EchoCaptureProvider

HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
WRONG = "Allow unrestricted access"


@pytest.fixture
def recording_client(tmp_path: Path) -> Iterator[TestClient]:
    app = create_app(
        settings=Settings(data_dir=tmp_path, api_token=AUTH_TOKEN, llm_provider="fake"),
        llm_provider=EchoCaptureProvider(),
        capture_runtime_client=DeterministicAudioCaptureRuntime(),
        source_processing_async_jobs=False,
        background_question_jobs=False,
    )
    with TestClient(app) as test_client:
        yield test_client


def _start_session(client: TestClient, project_id: str, body: dict) -> dict:
    response = client.post(f"/projects/{project_id}/practice-sessions", headers=HEADERS, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def _answer_wrong(client: TestClient, project_id: str, session_id: str, question_id: str) -> None:
    response = client.post(
        f"/projects/{project_id}/practice-sessions/{session_id}/attempts",
        headers=HEADERS,
        json={"question_id": question_id, "selected_answer": WRONG},
    )
    assert response.status_code == 201, response.text


def _citation(item: dict) -> tuple[int | None, int | None, int | None]:
    return (item["citation_page"], item["citation_start_ms"], item["citation_end_ms"])


def _stored_citations(client: TestClient, session_id: str) -> dict[str, tuple]:
    with client.app.state.database.connect() as connection:
        rows = connection.execute(
            """
            SELECT question_id, citation_page, citation_start_ms, citation_end_ms
            FROM practice_session_questions WHERE session_id = ?
            """,
            (session_id,),
        ).fetchall()
    return {row["question_id"]: tuple(row)[1:] for row in rows}


def _recorded_question(client: TestClient) -> tuple[str, str, dict, tuple]:
    """A project with a recording and a question on its first segment, and that time range."""

    project_id = _create_project(client, HEADERS)
    uploaded = client.post(
        f"/projects/{project_id}/sources",
        headers=HEADERS,
        files={"file": ("lecture.wav", minimal_audio(".wav"), "audio/wav")},
        data={"language_hint": "ja"},
    )
    assert uploaded.status_code == 201, uploaded.text
    recording_id = uploaded.json()["id"]
    question = _create_manual_question(client, HEADERS, project_id, recording_id)
    assert question["citation_locator_kind"] == "time"
    time_range = (None, question["citation_start_ms"], question["citation_end_ms"])
    assert None not in time_range[1:]
    return project_id, recording_id, question, time_range


def test_practice_and_review_keep_the_time_range_of_a_recording_question(
    recording_client: TestClient,
) -> None:
    client = recording_client
    project_id, recording_id, question, time_range = _recorded_question(client)

    session = _start_session(client, project_id, {"question_count": 1})
    assert [_citation(item) for item in session["questions"]] == [time_range]
    # The session's copy of the question keeps the time range.
    assert _stored_citations(client, session["id"]) == {question["id"]: time_range}

    _answer_wrong(client, project_id, session["id"], question["id"])
    _answer_wrong(client, project_id, session["id"], question["id"])

    wrong_answers = client.get(f"/projects/{project_id}/wrong-answers", headers=HEADERS).json()
    assert [_citation(item) for item in wrong_answers["items"]] == [time_range]
    summary = client.get(f"/projects/{project_id}/wrong-answers/summary", headers=HEADERS).json()
    assert [_citation(miss) for miss in summary["repeated_misses"]] == [time_range]
    # Weak areas stay grouped by source and page; a time range is shown per question only.
    assert [(cluster["source_id"], cluster["citation_page"]) for cluster in summary["clusters"]] == [
        (recording_id, None)
    ]
    assert "citation_start_ms" not in summary["clusters"][0]

    retry = _start_session(
        client,
        project_id,
        {"mode": "review_retry", "wrong_attempt_ids": [wrong_answers["items"][0]["attempt_id"]]},
    )
    assert [_citation(item) for item in retry["questions"]] == [time_range]
    assert _stored_citations(client, retry["id"]) == {question["id"]: time_range}


def test_practice_and_review_cite_a_page_and_no_time_range_for_page_and_unplaced_questions(
    client: TestClient, auth_headers
) -> None:
    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)
    paged = _create_manual_question(client, auth_headers, project_id, source_id)
    # Neither a page nor a time range: the question has only its excerpt to point back to.
    unplaced = _create_manual_question(
        client,
        auth_headers,
        project_id,
        source_id,
        question="Which rule has no place in its source?",
        citation_page=None,
    )
    expected = {paged["id"]: (1, None, None), unplaced["id"]: (None, None, None)}

    session = _start_session(client, project_id, {"question_count": 2})
    assert {item["id"]: _citation(item) for item in session["questions"]} == expected
    assert _stored_citations(client, session["id"]) == expected
    for question_id in expected:
        _answer_wrong(client, project_id, session["id"], question_id)

    wrong_answers = client.get(f"/projects/{project_id}/wrong-answers", headers=auth_headers)
    assert {
        item["question_id"]: _citation(item) for item in wrong_answers.json()["items"]
    } == expected
    summary = client.get(f"/projects/{project_id}/wrong-answers/summary", headers=auth_headers)
    assert [cluster["citation_page"] for cluster in summary.json()["clusters"]] == [None, 1]


def test_migration_37_gives_earlier_session_copies_of_recording_questions_their_time_range(
    recording_client: TestClient, tmp_path: Path
) -> None:
    client = recording_client
    project_id, recording_id, question, time_range = _recorded_question(client)
    edited = _create_manual_question(
        client, HEADERS, project_id, recording_id, question="Which ferry was edited?"
    )
    session = _start_session(client, project_id, {"question_count": 2})
    with client.app.state.database.connect() as connection:
        # An edit can give a recording question a page; its copy then has a page too, and
        # still gets the range its question stores.
        connection.execute(
            """
            UPDATE practice_session_questions SET citation_page = 4
            WHERE session_id = ? AND question_id = ?
            """,
            (session["id"], edited["id"]),
        )
        # A copy whose question is gone keeps no time range.
        connection.execute(
            """
            INSERT INTO practice_session_questions(
                session_id, project_id, question_id, question_order, question,
                choices_json, correct_answer, rationale, citation_page, source_excerpt,
                created_at, source_id
            )
            VALUES (?, ?, 'question-gone', 2, 'Gone?', '["A", "B"]', 'A', 'Why', NULL,
                'excerpt', 't0', NULL)
            """,
            (session["id"], project_id),
        )
        # Back to version 36: the session copies have no time range columns.
        connection.execute("ALTER TABLE practice_session_questions DROP COLUMN citation_start_ms")
        connection.execute("ALTER TABLE practice_session_questions DROP COLUMN citation_end_ms")
        connection.execute("DELETE FROM schema_migrations WHERE version = 37")

    reopened = Database(Settings(data_dir=tmp_path, api_token=AUTH_TOKEN, llm_provider="fake"))
    with reopened.connect() as connection:
        applied = connection.execute(
            "SELECT COUNT(*) FROM schema_migrations WHERE version = 37"
        ).fetchone()[0]

    assert applied == 1
    assert _stored_citations(client, session["id"]) == {
        question["id"]: time_range,
        edited["id"]: (4, edited["citation_start_ms"], edited["citation_end_ms"]),
        "question-gone": (None, None, None),
    }
