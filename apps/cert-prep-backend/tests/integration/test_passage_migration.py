"""Migration 40 on a database that the version before it wrote.

`tests/fixtures/database_version_39.sql` is the dump of a database made with the code of commit
cf7ac43b, the last one with version 39, through its API: a source, two questions of one group
with the group prompt of that time, a vocabulary question and a practice with a mistake. The
questions are invented.
"""

from __future__ import annotations

from contextlib import closing
from pathlib import Path
import sqlite3

from fastapi.testclient import TestClient
import pytest

from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings
from cert_prep_backend.platform.database import Database
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient
from test_database_migrations import _normalised_schema, _stop_at
from test_spaced_review_migration import _content

_VERSION_39 = Path(__file__).parents[1] / "fixtures" / "database_version_39.sql"
_HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
_TABLES = ("questions", "practice_session_questions")


@pytest.fixture
def version_39(tmp_path: Path) -> Settings:
    settings = Settings(data_dir=tmp_path, api_token=AUTH_TOKEN, llm_provider="fake")
    with closing(sqlite3.connect(settings.database_path)) as connection:
        connection.executescript(_VERSION_39.read_text(encoding="utf-8"))
    return settings


def test_the_stored_database_has_the_schema_of_version_39(
    version_39: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with closing(sqlite3.connect(version_39.database_path)) as connection:
        stored = _normalised_schema(connection)
    _stop_at(monkeypatch, 39)
    with Database(Settings(data_dir=tmp_path / "fresh", api_token="t")).connect() as connection:
        assert _normalised_schema(connection) == stored


def test_the_migration_adds_an_empty_passage_and_keeps_everything_else(
    version_39: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with monkeypatch.context() as before_the_migration:
        _stop_at(before_the_migration, 39)
        with Database(version_39).connect() as connection:
            before = _content(connection)

    _stop_at(monkeypatch, 40)
    with Database(version_39).connect() as connection:
        schema = _normalised_schema(connection)
        after = _content(connection)
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        assert connection.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    with Database(Settings(data_dir=tmp_path / "fresh", api_token="t")).connect() as connection:
        assert _normalised_schema(connection) == schema

    assert after["schema_migrations"].pop()["version"] == 40
    for table in _TABLES:
        assert before[table]
        assert {row.pop("passage") for row in after[table]} == {None}
    assert after == before


def test_an_old_question_can_be_given_its_passage_and_the_old_practice_stays(
    version_39: Settings,
) -> None:
    app = create_app(
        settings=version_39,
        capture_runtime_client=TestCaptureRuntimeClient(),
        source_processing_async_jobs=False,
    )
    with TestClient(app) as client:
        project = client.get("/projects", headers=_HEADERS).json()["items"][0]["id"]
        questions = client.get(f"/projects/{project}/questions", headers=_HEADERS).json()["items"]
        group = [item for item in questions if item["item_kind"] == "grouped_question"]
        assert [item["passage"] for item in questions] == [None] * 3

        edited = client.patch(
            f"/projects/{project}/questions/{group[0]['id']}",
            headers=_HEADERS,
            json={"passage": "The library stays open later."},
        ).json()
        assert edited["passage"] == "The library stays open later."
        # Two questions without a passage are not known to be about the same one.
        other = next(item for item in client.get(
            f"/projects/{project}/questions", headers=_HEADERS
        ).json()["items"] if item["id"] == group[1]["id"])
        assert other["passage"] is None

        mistakes = client.get(f"/projects/{project}/wrong-answers", headers=_HEADERS).json()["items"]
        assert [item["passage"] for item in mistakes] == [None]
