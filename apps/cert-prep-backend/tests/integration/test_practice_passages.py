"""A practice asks the questions about one passage one after another."""

from __future__ import annotations

from fastapi.testclient import TestClient
import pytest

from practice_test_support import (
    _answer,
    _create_manual_question,
    _create_project,
    _upload_source,
)

# Stored in this order, which is not the one of the source.
SOURCE_ORDER = {
    "cats-3": 30,
    "grammar-1": 5,
    "cats-1": 10,
    "dogs-2": 50,
    "cats-2": 20,
    "grammar-2": 35,
    "dogs-1": 40,
}
PASSAGES = {"cats": "Cats sleep.", "dogs": "Dogs bark."}


@pytest.fixture
def project(client: TestClient, auth_headers) -> tuple[str, str, dict[str, str]]:
    """A project with one source, and the name of each question by its id."""

    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)
    names: dict[str, str] = {}
    for name, source_order in SOURCE_ORDER.items():
        question = _create_manual_question(
            client, auth_headers, project_id, source_id, question=name, source_order=source_order
        )
        names[question["id"]] = name
        passage = PASSAGES.get(name.partition("-")[0])
        if passage is not None:
            updated = client.patch(
                f"/projects/{project_id}/questions/{question['id']}",
                headers=auth_headers,
                json={"passage": passage},
            )
            assert updated.status_code == 200, updated.text
    return project_id, source_id, names


def _start(client: TestClient, auth_headers, project_id: str, **body) -> dict:
    response = client.post(
        f"/projects/{project_id}/practice-sessions", headers=auth_headers, json=body
    )
    assert response.status_code == 201, response.text
    session = response.json()
    assert [question["id"] for question in session["questions"]] == session["question_ids"]
    return session


def _abandon(client: TestClient, auth_headers, project_id: str, session: dict) -> None:
    response = client.post(
        f"/projects/{project_id}/practice-sessions/{session['id']}/abandon", headers=auth_headers
    )
    assert response.status_code == 200


def _assert_passages_together(asked: list[str]) -> None:
    for passage in PASSAGES:
        of_passage = [name for name in asked if name.startswith(passage)]
        first = asked.index(of_passage[0]) if of_passage else 0
        assert asked[first : first + len(of_passage)] == sorted(of_passage)


def test_a_random_draw_keeps_them_together(client: TestClient, auth_headers, project) -> None:
    project_id, _, names = project
    draws: set[frozenset[str]] = set()
    for seed in range(12):
        body = {"mode": "random_draw", "question_count": 5, "random_seed": seed}
        session = _start(client, auth_headers, project_id, **body)
        _abandon(client, auth_headers, project_id, session)
        again = _start(client, auth_headers, project_id, **body)
        _abandon(client, auth_headers, project_id, again)

        assert again["question_ids"] == session["question_ids"]
        asked = [names[question_id] for question_id in session["question_ids"]]
        _assert_passages_together(asked)
        draws.add(frozenset(asked))
    assert {len(draw) for draw in draws} == {5}
    assert len(draws) > 1


def test_one_source_keeps_its_order(client: TestClient, auth_headers, project) -> None:
    project_id, source_id, names = project

    session = _start(client, auth_headers, project_id, mode="full_source", source_id=source_id)

    asked = [names[question_id] for question_id in session["question_ids"]]
    assert asked == sorted(SOURCE_ORDER, key=lambda name: SOURCE_ORDER[name])


def test_a_review_of_mistakes_keeps_them_together(
    client: TestClient, auth_headers, project
) -> None:
    project_id, source_id, names = project
    session = _start(client, auth_headers, project_id, mode="full_source", source_id=source_id)
    missed = {
        names[question_id]: _answer(
            client, auth_headers, project_id, session["id"], question_id, "Allow unrestricted access"
        )["id"]
        for question_id in session["question_ids"]
    }

    review = _start(
        client,
        auth_headers,
        project_id,
        mode="review_retry",
        wrong_attempt_ids=[
            missed[name]
            for name in ("cats-2", "dogs-2", "cats-1", "grammar-1", "cats-3", "dogs-1")
        ],
    )

    assert [names[question_id] for question_id in review["question_ids"]] == [
        "cats-1",
        "cats-2",
        "cats-3",
        "dogs-1",
        "dogs-2",
        "grammar-1",
    ]
