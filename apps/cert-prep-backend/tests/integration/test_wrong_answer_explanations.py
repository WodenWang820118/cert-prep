"""The explanation route: which mistakes it answers for, and with what codes it refuses."""

from __future__ import annotations

from collections.abc import Iterator
import json
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from cert_prep_backend.ai_providers.domain.provider import ProviderHealth
from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient
from practice_test_support import (
    _answer,
    _clear_mistake,
    _create_manual_question,
    _create_project,
    _upload_source,
)


class ExplainingModel:
    provider = "test-provider"
    model = "test-model"

    def __init__(self) -> None:
        self.available = True
        self.prompts: list[str] = []

    def health(self) -> ProviderHealth:
        return ProviderHealth(
            provider=self.provider,
            model=self.model,
            available=self.available,
            detail="ready" if self.available else "The model is not installed.",
        )

    def generate_structured_json(self, *, messages, **_options) -> str:
        self.prompts.append(messages[0]["content"])
        return json.dumps(
            {
                "clue": "access model",
                "link": "The source keeps permissions scoped.",
                "check_next_time": "Look for the control.",
            }
        )


def _client(tmp_path: Path, model: ExplainingModel | None) -> TestClient:
    return TestClient(
        create_app(
            settings=Settings(data_dir=tmp_path, api_token=AUTH_TOKEN, llm_provider="fake"),
            capture_runtime_client=TestCaptureRuntimeClient(),
            llm_provider=model,
            source_processing_async_jobs=False,
        )
    )


@pytest.fixture
def model() -> ExplainingModel:
    return ExplainingModel()


@pytest.fixture
def client(tmp_path: Path, model: ExplainingModel) -> Iterator[TestClient]:
    with _client(tmp_path, model) as test_client:
        yield test_client


def _make_mistake(client: TestClient, auth_headers) -> dict:
    """One wrong answer to a question whose explanation the learner wrote."""

    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)
    question = _create_manual_question(client, auth_headers, project_id, source_id)
    session = client.post(
        f"/projects/{project_id}/practice-sessions",
        headers=auth_headers,
        json={"question_count": 1},
    ).json()
    attempt = _answer(
        client, auth_headers, project_id, session["id"], question["id"], "Allow unrestricted access"
    )
    return {
        "project": project_id,
        "source": source_id,
        "session": session["id"],
        "question": question["id"],
        "attempt": attempt["id"],
    }


@pytest.fixture
def mistake(client: TestClient, auth_headers) -> dict:
    return _make_mistake(client, auth_headers)


def _explain(client: TestClient, auth_headers, mistake: dict, **changes):
    target = {"language": "en", **mistake, **changes}
    return client.post(
        f"/projects/{target['project']}/wrong-answers/{target['attempt']}/explanation",
        headers=auth_headers,
        json={"language": target["language"]},
    )


def test_an_explanation_connects_the_question_with_the_learners_words(
    client: TestClient, auth_headers, model: ExplainingModel, mistake: dict
) -> None:
    response = _explain(client, auth_headers, mistake)

    assert response.status_code == 200
    assert response.json() == {
        "attempt_id": mistake["attempt"],
        "clue": "access model",
        "why_correct": "The source keeps permissions scoped.",
        "check_next_time": "Look for the control.",
        "provider": "test-provider",
        "model": "test-model",
    }
    (prompt,) = model.prompts
    assert "The document says permissions should remain scoped." in prompt


def test_the_explanation_is_in_the_language_of_the_interface(
    client: TestClient, auth_headers, model: ExplainingModel, mistake: dict
) -> None:
    for language in ("en", "zh-Hant"):
        assert _explain(client, auth_headers, mistake, language=language).status_code == 200
    english, chinese = model.prompts
    assert "Write in English." in english
    assert "用繁體中文（臺灣用語）書寫" in chinese

    assert _explain(client, auth_headers, mistake, language="ja").status_code == 422


@pytest.mark.parametrize(
    ("origin", "rationale", "code"),
    [
        ("model", "The model's words.", "rationale_written_by_model"),
        (None, None, "rationale_missing"),
    ],
)
def test_the_route_refuses_when_nothing_reliable_carries_the_explanation(
    client: TestClient,
    auth_headers,
    model: ExplainingModel,
    mistake: dict,
    origin: str | None,
    rationale: str | None,
    code: str,
) -> None:
    with client.app.state.database.connect() as connection:
        connection.execute(
            "UPDATE practice_session_questions SET rationale = ?, rationale_origin = ?",
            (rationale, origin),
        )

    response = _explain(client, auth_headers, mistake)

    assert response.status_code == 409
    assert response.json()["code"] == code
    assert model.prompts == []


def test_an_unavailable_model_is_an_error_and_not_an_explanation(
    client: TestClient, auth_headers, model: ExplainingModel, mistake: dict
) -> None:
    model.available = False

    response = _explain(client, auth_headers, mistake)

    assert response.status_code == 503
    assert response.json() == {
        "code": "provider_unavailable",
        "message": "The model is not installed.",
    }


def test_the_provider_without_a_model_cannot_explain(tmp_path: Path, auth_headers) -> None:
    with _client(tmp_path, None) as test_client:
        response = _explain(test_client, auth_headers, _make_mistake(test_client, auth_headers))

    assert response.status_code == 503
    assert response.json()["code"] == "provider_unavailable"


def test_the_answer_that_clears_a_mistake_does_not_take_its_explanation_away(
    client: TestClient, auth_headers, mistake: dict
) -> None:
    _clear_mistake(
        client,
        auth_headers,
        mistake["project"],
        mistake["session"],
        mistake["question"],
        "Use least privilege",
    )
    listed = client.get(f"/projects/{mistake['project']}/wrong-answers", headers=auth_headers)
    assert listed.json()["items"] == []

    assert _explain(client, auth_headers, mistake).status_code == 200


def test_there_is_no_explanation_for_a_right_answer_or_an_unknown_one_or_another_project(
    client: TestClient, auth_headers, mistake: dict
) -> None:
    right = _answer(
        client,
        auth_headers,
        mistake["project"],
        mistake["session"],
        mistake["question"],
        "Use least privilege",
    )

    for changes in (
        {"attempt": right["id"]},
        {"attempt": str(uuid4())},
        {"project": _create_project(client, auth_headers)},
    ):
        response = _explain(client, auth_headers, mistake, **changes)
        assert response.status_code == 404
        assert response.json() == {"code": "not_found", "message": "Wrong answer not found."}


def test_the_explanation_loads_only_its_own_question(
    client: TestClient, auth_headers, mistake: dict
) -> None:
    now = "2026-06-11T00:10:00+00:00"
    corrupt_question_id = str(uuid4())
    with client.app.state.database.connect() as connection:
        connection.execute(
            """
            INSERT INTO questions(
                id, project_id, source_id, chunk_id, question, choices_json, answer,
                citation_page, created_at, updated_at
            )
            VALUES (?, ?, ?, NULL, 'Malformed unrelated question?', 'not-json', 'Correct', 1, ?, ?)
            """,
            (corrupt_question_id, mistake["project"], mistake["source"], now, now),
        )
        connection.execute(
            """
            INSERT INTO practice_attempts(
                id, session_id, project_id, question_id, selected_answer,
                is_correct, created_at
            )
            VALUES (?, ?, ?, ?, 'Wrong', 0, ?)
            """,
            (str(uuid4()), mistake["session"], mistake["project"], corrupt_question_id, now),
        )

    assert _explain(client, auth_headers, mistake).status_code == 200
