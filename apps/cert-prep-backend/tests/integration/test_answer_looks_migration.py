"""Migration 39 on a database that the version before it wrote.

`tests/fixtures/database_version_38.sql` is the dump of a database made with the code of commit
866484c4, the last one with version 38, through its API. The questions are invented. Its practice
has the cases in which a right answer counted on a day on which a choice had been removed before.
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
from cert_prep_backend.practice.api import router as practice_router
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient
from test_database_migrations import _normalised_schema, _stop_at
from test_spaced_review_migration import _content

_VERSION_38 = Path(__file__).parents[1] / "fixtures" / "database_version_38.sql"
_HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
_ADDED_COLUMN = ", answer_shown INTEGER CHECK (answer_shown IN (0, 1))"


@pytest.fixture
def version_38(tmp_path: Path) -> Settings:
    settings = Settings(data_dir=tmp_path, api_token=AUTH_TOKEN, llm_provider="fake")
    with closing(sqlite3.connect(settings.database_path)) as connection:
        connection.executescript(_VERSION_38.read_text(encoding="utf-8"))
    return settings


def test_the_stored_database_has_the_schema_of_version_38(
    version_38: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with closing(sqlite3.connect(version_38.database_path)) as connection:
        stored = _normalised_schema(connection)
    _stop_at(monkeypatch, 38)
    with Database(Settings(data_dir=tmp_path / "fresh", api_token="t")).connect() as connection:
        assert _normalised_schema(connection) == stored


def test_the_migration_adds_a_column_and_a_table_and_keeps_everything_else(
    version_38: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    with monkeypatch.context() as before_the_migration:
        _stop_at(before_the_migration, 38)
        with Database(version_38).connect() as connection:
            schema_before = {name: sql for _, name, _, sql in _normalised_schema(connection)}
            before = _content(connection)

    _stop_at(monkeypatch, 39)
    with Database(version_38).connect() as connection:
        schema_after = {name: sql for _, name, _, sql in _normalised_schema(connection)}
        after = _content(connection)
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        assert connection.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    with Database(Settings(data_dir=tmp_path / "fresh", api_token="t")).connect() as connection:
        fresh = {name: sql for _, name, _, sql in _normalised_schema(connection)}

    assert fresh == schema_after
    assert set(schema_after) - set(schema_before) == {
        "practice_answer_looks",
        "idx_practice_answer_looks_project",
    }
    changed = {name for name, sql in schema_before.items() if schema_after[name] != sql}
    assert changed == {"practice_attempts"}
    attempts = schema_after["practice_attempts"]
    assert attempts.count(_ADDED_COLUMN) == 1
    assert "".join(attempts.replace(_ADDED_COLUMN, "").split()) == "".join(
        schema_before["practice_attempts"].split()
    )

    assert after.pop("practice_answer_looks") == []
    assert after["schema_migrations"].pop()["version"] == 39
    assert {row.pop("answer_shown") for row in after["practice_attempts"]} == {None}
    assert after == before


def test_what_counted_after_help_on_the_same_day_still_counts(
    version_38: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = create_app(
        settings=version_38,
        capture_runtime_client=TestCaptureRuntimeClient(),
        source_processing_async_jobs=False,
    )
    monkeypatch.setattr(practice_router, "utc_now", lambda: "2026-12-20T12:00:00+00:00")
    with TestClient(app) as client:
        project = client.get("/projects", headers=_HEADERS).json()["items"][0]["id"]
        mistakes = client.get(f"/projects/{project}/wrong-answers", headers=_HEADERS).json()["items"]

    # What version 38 itself answered, with one cleared question that stays cleared. Only the
    # question that was helped and not answered again was due since December 2 then.
    assert [
        (item["question"], item["review_days_done"], item["next_review_on"], item["is_due"])
        for item in mistakes
    ] == [
        ("Right once?", 1, "2026-12-05", True),
        ("Helped and still due?", 0, "2026-12-04", True),
        ("Counted after help on the same day?", 1, "2026-12-05", True),
    ]


def test_the_new_column_takes_only_its_own_values(version_38: Settings) -> None:
    with pytest.raises(sqlite3.IntegrityError), Database(version_38).connect() as connection:
        connection.execute("UPDATE practice_attempts SET answer_shown = 2")
