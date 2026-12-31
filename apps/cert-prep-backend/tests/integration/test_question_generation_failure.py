"""Why a request for questions failed, as a code that the interface puts into words. All text is
invented; what the model or Ollama said stays in the log."""

from __future__ import annotations

import logging
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import conftest
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient, minimal_pdf
from llm_test_fakes import RecordingOllamaClient
from cert_prep_backend.ai_providers.infrastructure.ollama_transport import OllamaProvider
from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings

HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
MODEL = "qwen3.5:4b"
NOTES = "Lamps stand on shelves in the hall."
EXAM_PAGE = (
    "Mondai 1 Choose the best reading. 1 Correct reading? 1 seikai 2 gotou 3 betsu 4 hoka "
    "2 Another reading? 1 ichi 2 ni 3 san 4 yon"
)


class UnreachableOllama(RecordingOllamaClient):
    def list(self) -> dict:
        raise ConnectionError("connection refused")


def _ollama(
    *, installed: bool = True, reply: str = "ok", fails: Exception | None = None
) -> RecordingOllamaClient:
    return RecordingOllamaClient(
        models=[MODEL] if installed else [],
        chat_content=reply,
        fail_models={MODEL: fails} if fails else None,
    )


def _client(data_dir: Path, ollama: RecordingOllamaClient, **settings: bool) -> TestClient:
    return TestClient(
        create_app(
            settings=Settings(data_dir=data_dir, api_token=AUTH_TOKEN, **settings),
            llm_provider=OllamaProvider("http://127.0.0.1:11434", MODEL, 1, client=ollama),
            capture_runtime_client=TestCaptureRuntimeClient(),
            source_processing_async_jobs=False,
            background_question_jobs=False,
        )
    )


def _source_path(client: TestClient) -> str:
    project_id = client.post("/projects", headers=HEADERS, json={"name": "Lamps"}).json()["id"]
    source = client.post(
        f"/projects/{project_id}/sources",
        headers=HEADERS,
        files={"file": ("lamps.pdf", minimal_pdf("Synthetic."), "application/pdf")},
    ).json()
    return f"/projects/{project_id}/sources/{source['id']}"


def _ask(client: TestClient, source_path: str) -> dict:
    return client.post(
        f"{source_path}/question-generations",
        headers=HEADERS,
        json={"limit": 50, "strategy": "hybrid_reasoning"},
    ).json()


@pytest.mark.parametrize(
    ("ollama", "failure", "words"),
    [
        (_ollama(installed=False), "model_missing", "model not found"),
        (
            _ollama(fails=RuntimeError(f"model '{MODEL}' not found (status code: 404)")),
            "model_missing",
            "status code: 404",
        ),
        (UnreachableOllama(models=[]), "model_unavailable", "connection refused"),
        (_ollama(fails=RuntimeError("runner stopped")), "model_unavailable", "runner stopped"),
        (_ollama(fails=TimeoutError("timed out")), "model_timed_out", "timed out"),
        (_ollama(reply="no JSON"), "answer_unreadable", "invalid JSON"),
    ],
)
def test_a_failed_request_names_the_reason_and_logs_the_words(
    tmp_path: Path, monkeypatch, caplog, ollama: RecordingOllamaClient, failure: str, words: str
) -> None:
    monkeypatch.setattr(conftest, "_fake_source_pages", lambda *_args: [NOTES])
    with _client(tmp_path, ollama) as client, caplog.at_level(logging.WARNING):
        operation = _ask(client, _source_path(client))

    assert (operation["status"], operation["error"]) == ("failed", failure)
    assert words in caplog.text


@pytest.mark.parametrize(
    ("words", "status"),
    [
        (f"model '{MODEL}' not found (status code: 404)", "skipped_missing_model"),
        ("runner stopped", "skipped_provider_unavailable"),
    ],
)
def test_a_job_of_an_import_tells_a_missing_model_from_one_that_does_not_work(
    tmp_path: Path, monkeypatch, words: str, status: str
) -> None:
    monkeypatch.setattr(conftest, "_fake_source_pages", lambda *_args: [EXAM_PAGE])
    ollama = _ollama(fails=RuntimeError(words))
    with _client(tmp_path, ollama, question_jobs_on_upload=True) as client:
        path = _source_path(client)
        jobs = client.get(f"{path}/question-jobs", headers=HEADERS).json()["items"]

    assert [job["status"] for job in jobs] == [status]


def test_a_failure_stored_by_an_earlier_version_keeps_its_words_to_itself(tmp_path: Path) -> None:
    with _client(tmp_path, _ollama(installed=False)) as client:
        path = _source_path(client)
        operation = _ask(client, path)
        with client.app.state.database.connect() as connection:
            connection.execute(
                "UPDATE manual_question_generations SET error = 'Ollama unavailable: 10061'"
            )

        read = client.get(f"{path}/question-generations/{operation['id']}", headers=HEADERS).json()

    assert read["error"] == "unexpected"
