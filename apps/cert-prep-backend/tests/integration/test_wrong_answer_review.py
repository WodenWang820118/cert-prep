from datetime import datetime
import json
from uuid import uuid4

from fastapi.testclient import TestClient

from cert_prep_backend.practice.api import router as practice_router
from practice_test_support import (
    _clear_mistake,
    _create_manual_question,
    _create_project,
    _upload_source,
)


def test_the_list_reads_attempts_of_one_moment_in_the_order_they_were_made(
    client: TestClient, auth_headers, monkeypatch
) -> None:
    monkeypatch.setattr(
        practice_router,
        "utc_now",
        lambda: "2026-07-16T00:00:00+00:00",
    )
    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)
    repeated_question = _create_manual_question(client, auth_headers, project_id, source_id)
    cleared_question = _create_manual_question(
        client,
        auth_headers,
        project_id,
        source_id,
        question="Which credential lifetime is preferred?",
        choices=["Short-lived", "Permanent"],
        answer="Short-lived",
        rationale="The source favors short-lived credentials.",
    )
    session = client.post(
        f"/projects/{project_id}/practice-sessions",
        headers=auth_headers,
        json={"mode": "full_source", "source_id": source_id},
    ).json()
    for _ in range(2):
        response = client.post(
            f"/projects/{project_id}/practice-sessions/{session['id']}/attempts",
            headers=auth_headers,
            json={
                "question_id": repeated_question["id"],
                "selected_answer": "Allow unrestricted access",
            },
        )
        assert response.status_code == 201
    response = client.post(
        f"/projects/{project_id}/practice-sessions/{session['id']}/attempts",
        headers=auth_headers,
        json={"question_id": cleared_question["id"], "selected_answer": "Permanent"},
    )
    assert response.status_code == 201
    _clear_mistake(
        client,
        auth_headers,
        project_id,
        session["id"],
        cleared_question["id"],
        "Short-lived",
        missed_at=datetime.fromisoformat("2026-07-16T00:00:00+00:00"),
    )

    response = client.get(f"/projects/{project_id}/wrong-answers", headers=auth_headers)

    assert response.status_code == 200
    # The cleared question has left, and the other one was missed twice.
    assert [
        (item["question_id"], item["miss_count"], item["source_excerpt"])
        for item in response.json()["items"]
    ] == [(repeated_question["id"], 2, repeated_question["source_excerpt"])]


def test_wrong_answer_review_uses_latest_attempt_session_snapshot(
    client: TestClient, auth_headers
) -> None:
    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)
    question = _create_manual_question(client, auth_headers, project_id, source_id)
    old_key_session = client.post(
        f"/projects/{project_id}/practice-sessions",
        headers=auth_headers,
        json={"question_count": 1},
    ).json()
    completed_old_session = client.post(
        f"/projects/{project_id}/practice-sessions/{old_key_session['id']}/attempts",
        headers=auth_headers,
        json={
            "question_id": question["id"],
            "selected_answer": "Use least privilege",
        },
    )
    assert completed_old_session.status_code == 201

    updated = client.patch(
        f"/projects/{project_id}/questions/{question['id']}",
        headers=auth_headers,
        json={
            "choices": ["Rotate keys after launch", "Allow unrestricted access"],
            "answer": "Rotate keys after launch",
            "rationale": "The live question was edited after session creation.",
        },
    )
    assert updated.status_code == 200
    new_key_session = client.post(
        f"/projects/{project_id}/practice-sessions",
        headers=auth_headers,
        json={"question_count": 1},
    ).json()
    older_wrong = client.post(
        f"/projects/{project_id}/practice-sessions/{new_key_session['id']}/attempts",
        headers=auth_headers,
        json={
            "question_id": question["id"],
            "selected_answer": "Allow unrestricted access",
        },
    )
    assert older_wrong.status_code == 201
    newer_wrong = client.post(
        f"/projects/{project_id}/practice-sessions/{old_key_session['id']}/attempts",
        headers=auth_headers,
        json={
            "question_id": question["id"],
            "selected_answer": "Allow unrestricted access",
        },
    )
    assert newer_wrong.status_code == 201

    response = client.get(f"/projects/{project_id}/wrong-answers", headers=auth_headers)

    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 1
    assert items[0]["attempt_id"] == newer_wrong.json()["id"]
    assert items[0]["correct_answer"] == "Use least privilege"

def test_wrong_answers_do_not_join_questions_across_projects(
    client: TestClient, auth_headers
) -> None:
    owner_project_id = _create_project(client, auth_headers)
    foreign_project_id = _create_project(client, auth_headers)
    foreign_source_id = _upload_source(client, auth_headers, foreign_project_id)
    foreign_question = _create_manual_question(
        client,
        auth_headers,
        foreign_project_id,
        foreign_source_id,
    )
    session_id = str(uuid4())
    attempt_id = str(uuid4())
    now = "2026-06-11T00:20:00+00:00"

    with client.app.state.database.connect() as connection:
        connection.execute(
            """
            INSERT INTO practice_sessions(
                id, project_id, question_ids_json, mode, source_id,
                requested_question_count, random_seed, status, created_at, completed_at
            )
            VALUES (?, ?, ?, 'random_draw', NULL, 1, NULL, 'active', ?, NULL)
            """,
            (session_id, owner_project_id, json.dumps([foreign_question["id"]]), now),
        )
        connection.execute(
            """
            INSERT INTO practice_attempts(
                id, session_id, project_id, question_id, selected_answer,
                is_correct, created_at
            )
            VALUES (?, ?, ?, ?, ?, 0, ?)
            """,
            (
                attempt_id,
                session_id,
                owner_project_id,
                foreign_question["id"],
                "Allow unrestricted access",
                now,
            ),
        )

    response = client.get(
        f"/projects/{owner_project_id}/wrong-answers",
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json()["items"] == []
