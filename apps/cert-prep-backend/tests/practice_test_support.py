from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from cert_prep_backend.practice.api import router as practice_router
from conftest import minimal_pdf


_USE_CHUNK_EVIDENCE = object()


def _create_project(client: TestClient, auth_headers) -> str:
    response = client.post("/projects", headers=auth_headers, json={"name": "Azure"})
    assert response.status_code == 201
    return response.json()["id"]

def _upload_source(client: TestClient, auth_headers, project_id: str) -> str:
    response = client.post(
        f"/projects/{project_id}/sources",
        headers=auth_headers,
        files={
            "file": (
                "azure.pdf",
                minimal_pdf("Least privilege keeps cloud permissions scoped."),
                "application/pdf",
            )
        },
    )
    assert response.status_code == 201
    return response.json()["id"]

def _generate_playable_question(
    client: TestClient,
    auth_headers,
    project_id: str,
    source_id: str,
) -> dict:
    response = client.post(
        f"/projects/{project_id}/sources/{source_id}/questions",
        headers=auth_headers,
        json={"limit": 1, "strategy": "hybrid_reasoning"},
    )
    assert response.status_code == 201
    authored_question = response.json()["items"][0]
    return authored_question

def _create_manual_question(
    client: TestClient,
    auth_headers,
    project_id: str,
    source_id: str,
    *,
    question: str = "Which access model should be applied?",
    choices: list[str] | None = None,
    answer: str | None = "Use least privilege",
    rationale: str | None = "The document says permissions should remain scoped.",
    citation_page: int | None | object = _USE_CHUNK_EVIDENCE,
    source_excerpt: str | None | object = _USE_CHUNK_EVIDENCE,
    source_order: int | None = None,
    passage: str | None = None,
) -> dict:
    chunks_response = client.get(
        f"/projects/{project_id}/sources/{source_id}/chunks",
        headers=auth_headers,
    )
    assert chunks_response.status_code == 200
    chunk = chunks_response.json()["items"][0]
    created = client.post(
        f"/projects/{project_id}/questions",
        headers=auth_headers,
        json={
            "question": question,
            "choices": choices or ["Use least privilege", "Allow unrestricted access"],
            "answer": answer,
            "rationale": rationale,
            "source_id": source_id,
            "chunk_id": chunk["id"],
            "citation_page": (
                chunk["page_number"]
                if citation_page is _USE_CHUNK_EVIDENCE
                else citation_page
            ),
            "source_excerpt": (
                chunk["source_excerpt"]
                if source_excerpt is _USE_CHUNK_EVIDENCE
                else source_excerpt
            ),
            "source_order": source_order,
            "item_kind": "vocabulary_single",
            "passage": passage,
        },
    )
    assert created.status_code == 201
    return created.json()

def _answer(
    client: TestClient,
    auth_headers,
    project_id: str,
    session_id: str,
    question_id: str,
    selected_answer: str,
    *,
    at: datetime | None = None,
    choice_removed: bool | None = None,
) -> dict:
    """Answer a question now, or with the service's clock at another moment."""

    body: dict = {"question_id": question_id, "selected_answer": selected_answer}
    if choice_removed is not None:
        body["choice_removed"] = choice_removed
    moment = at or datetime.now(timezone.utc)
    with patch.object(practice_router, "utc_now", lambda: moment.isoformat()):
        response = client.post(
            f"/projects/{project_id}/practice-sessions/{session_id}/attempts",
            headers=auth_headers,
            json=body,
        )
    assert response.status_code == 201, response.text
    return response.json()


def _clear_mistake(
    client: TestClient,
    auth_headers,
    project_id: str,
    session_id: str,
    question_id: str,
    answer: str,
    *,
    missed_at: datetime | None = None,
) -> None:
    """Three right answers, 1, 3 and 7 days apart, after a mistake made just now."""

    missed_at = missed_at or datetime.now(timezone.utc)
    for days in (1, 4, 11):
        attempt = _answer(
            client,
            auth_headers,
            project_id,
            session_id,
            question_id,
            answer,
            at=missed_at + timedelta(days=days),
        )
        assert attempt["is_correct"] is True
