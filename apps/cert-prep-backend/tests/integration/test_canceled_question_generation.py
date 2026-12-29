"""A canceled generation asks the model nothing more. All text is invented."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient
import pytest

import conftest
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient, minimal_pdf
from llm_test_fakes import RecordingOllamaClient
from cert_prep_backend.ai_providers.infrastructure.ollama_transport import OllamaProvider
from cert_prep_backend.authoring.domain.models import QuestionGenerationStrategy
from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings

HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
READ = "{number} Which lamp is on shelf {number}?\n1 red{number}\n2 green\n3 blue\n4 grey"
UNREAD = "Choose one. Which lamp is on shelf {number}? alpha | beta | gamma | delta"


class CancelingClient(RecordingOllamaClient):
    """The learner cancels while the model works on its first call."""

    def __init__(self, reply: dict | str) -> None:
        content = reply if isinstance(reply, str) else json.dumps(reply)
        super().__init__(models=["qwen3.5:4b"], chat_content=content)
        self.cancel = lambda: None

    def chat(self, **kwargs) -> dict:
        reply = super().chat(**kwargs)
        if len(self.chat_calls) == 1:
            self.cancel()
        return reply


def _client(tmp_path, model: CancelingClient, **settings) -> TestClient:
    return TestClient(
        create_app(
            settings=Settings(
                data_dir=tmp_path, api_token=AUTH_TOKEN, reading_solver_enabled=False, **settings
            ),
            llm_provider=OllamaProvider("http://127.0.0.1:11434", "qwen3.5:4b", 1, client=model),
            capture_runtime_client=TestCaptureRuntimeClient(),
            source_processing_async_jobs=False,
            background_question_jobs=False,
        )
    )


def _project(client: TestClient) -> str:
    return client.post("/projects", headers=HEADERS, json={"name": "Lamps"}).json()["id"]


def _import(client: TestClient, project_id: str) -> str:
    files = {"file": ("lamps.pdf", minimal_pdf("Synthetic."), "application/pdf")}
    response = client.post(f"/projects/{project_id}/sources", headers=HEADERS, files=files)
    return response.json()["id"]


def _questions(client: TestClient, project_id: str) -> list[dict]:
    return client.get(f"/projects/{project_id}/questions", headers=HEADERS).json()["items"]


@pytest.mark.parametrize(
    ("page", "reply", "calls_without_cancel"),
    [
        (READ, {"answer": "1", "rationale": "It says so.", "confidence": 0.9}, 3),
        # Each page is asked for twice when the first reply has no question.
        (UNREAD, {"items": []}, 6),
        # A reply that cannot be read is asked for again.
        (UNREAD, "no JSON", 12),
    ],
)
def test_a_canceled_request_ends_before_the_next_call_and_stores_nothing(
    tmp_path, monkeypatch, page, reply, calls_without_cancel
) -> None:
    pages = [page.format(number=number) for number in (1, 2, 3)]
    monkeypatch.setattr(conftest, "_fake_source_pages", lambda *_args: pages)
    model = CancelingClient(reply)
    with _client(tmp_path, model, question_jobs_on_upload=False) as client:
        project_id = _project(client)
        source_id = _import(client, project_id)
        database = client.app.state.database
        scheduler = client.app.state.question_job_scheduler

        def request():
            return scheduler.start_manual_operation(
                database, project_id=project_id, source_id=source_id, limit=50,
                strategy=QuestionGenerationStrategy.HYBRID_REASONING,
            )

        def cancel() -> None:
            with database.connect() as connection:
                (operation_id,) = connection.execute(
                    "SELECT id FROM manual_question_generations WHERE status = 'running'"
                ).fetchone()
            scheduler.cancel_manual_operation(
                database, project_id=project_id, source_id=source_id, operation_id=operation_id
            )

        model.cancel = cancel
        operation = request()

        assert (operation.status, operation.phase, operation.error) == ("canceled", "canceled", None)
        assert len(model.chat_calls) == 1
        assert _questions(client, project_id) == []
        # The place is free: the next request runs to its end.
        assert request().status in ("succeeded", "failed")
        assert len(model.chat_calls) == 1 + calls_without_cancel


def test_a_canceled_background_job_ends_before_the_next_call(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(
        conftest, "_fake_source_pages", lambda *_args: [READ.format(number=1), READ.format(number=2)]
    )
    # Not one of the choices: such an answer is asked for again.
    model = CancelingClient({"answer": "9", "rationale": "", "confidence": 0.9})
    with _client(tmp_path, model, question_jobs_on_upload=True) as client:
        project_id = _project(client)
        database = client.app.state.database

        def cancel() -> None:
            with database.connect() as connection:
                source_id, job_id = connection.execute(
                    "SELECT source_id, id FROM question_generation_jobs WHERE status = 'running'"
                ).fetchone()
            client.app.state.question_generation_job_repository.cancel(
                project_id, source_id, job_id
            )

        model.cancel = cancel
        source_id = _import(client, project_id)
        path = f"/projects/{project_id}/sources/{source_id}/question-jobs"
        jobs = client.get(path, headers=HEADERS).json()["items"]

        assert [job["status"] for job in jobs][0] == "canceled"
        assert "shelf 2" in model.chat_calls[1]["messages"][-1]["content"]
        assert _questions(client, project_id) == []
