"""Migration 41 on a database that the version before it wrote.

`tests/fixtures/database_version_40.sql` is the dump of a database made with the code of version
40 through its API: a source with two exam pages, a request that found one question, and a request
that the app was closed on, which was entered by hand. All text is invented.
"""

from __future__ import annotations

from contextlib import closing
import json
from pathlib import Path
import sqlite3

from fastapi.testclient import TestClient
import pytest

from cert_prep_backend.ai_providers.infrastructure.ollama_transport import OllamaProvider
from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings
from cert_prep_backend.platform.database import Database
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient
from llm_test_fakes import RecordingOllamaClient
from test_database_migrations import _normalised_schema, _stop_at
from test_spaced_review_migration import _content

_VERSION_40 = Path(__file__).parents[1] / "fixtures" / "database_version_40.sql"


@pytest.fixture
def version_40(tmp_path: Path) -> Settings:
    settings = Settings(data_dir=tmp_path, api_token=AUTH_TOKEN, question_jobs_on_upload=False)
    with closing(sqlite3.connect(settings.database_path)) as connection:
        connection.executescript(_VERSION_40.read_text(encoding="utf-8"))
    return settings


def test_the_stored_database_has_the_schema_of_version_40(
    version_40: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with closing(sqlite3.connect(version_40.database_path)) as connection:
        stored = _normalised_schema(connection)
    _stop_at(monkeypatch, 40)
    with Database(Settings(data_dir=tmp_path / "fresh", api_token="t")).connect() as connection:
        assert _normalised_schema(connection) == stored


def test_the_migration_adds_the_progress_and_an_empty_record_and_keeps_everything_else(
    version_40: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with monkeypatch.context() as before_the_migration:
        _stop_at(before_the_migration, 40)
        with Database(version_40).connect() as connection:
            before = _content(connection)

    _stop_at(monkeypatch, 41)
    with Database(version_40).connect() as connection:
        schema = _normalised_schema(connection)
        after = _content(connection)
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        assert connection.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    with Database(Settings(data_dir=tmp_path / "fresh", api_token="t")).connect() as connection:
        assert _normalised_schema(connection) == schema

    assert after["schema_migrations"].pop()["version"] == 41
    # Nothing is known about the pages that older requests asked for.
    assert after.pop("searched_pages") == []
    requests = after["manual_question_generations"]
    assert len(requests) == 2
    assert {(row.pop("pages_done"), row.pop("pages_total")) for row in requests} == {(0, 0)}
    assert after == before


def test_an_interrupted_request_of_the_older_version_runs_to_its_end(version_40: Settings) -> None:
    model = RecordingOllamaClient(models=["qwen3.5:4b"], chat_content=json.dumps({"items": []}))
    app = create_app(
        settings=version_40,
        llm_provider=OllamaProvider("http://127.0.0.1:11434", "qwen3.5:4b", 1, client=model),
        capture_runtime_client=TestCaptureRuntimeClient(),
        source_processing_async_jobs=False,
        background_question_jobs=False,
    )
    with TestClient(app), app.state.database.connect() as connection:
        request = connection.execute(
            "SELECT status, pages_done, pages_total FROM manual_question_generations"
            " WHERE id = 'interrupted'"
        ).fetchone()
        assert tuple(request) == ("succeeded", 2, 2)
        assert connection.execute("SELECT COUNT(*) FROM searched_pages").fetchone()[0] == 2
