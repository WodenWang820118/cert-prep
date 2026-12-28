"""Migration 38 on a database that the version before it wrote.

`tests/fixtures/database_version_37.sql` is the dump of a database made with the code of commit
a4b68051, the last one with version 37, through its API and question jobs. The questions are
invented. Its practice has every case of the old rule, where one right answer cleared a mistake.
"""

from __future__ import annotations

from contextlib import closing
from pathlib import Path
import sqlite3
from typing import Any

from fastapi.testclient import TestClient
import pytest

from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings
from cert_prep_backend.platform.database import Database
from cert_prep_backend.practice.api import router as practice_router
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient
from test_database_migrations import _normalised_schema, _rows, _stop_at

_VERSION_37 = Path(__file__).parents[1] / "fixtures" / "database_version_37.sql"
_HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}

SHOUT = "絶叫が会場に響いた。"
CAT = "庭に一匹の猫が来た。"
RAIN = "「雨」と逆の意味になる語はどれか。"
TICKET = "切符は三百円だった。"
BUSY = "彼は忙しい（　）、毎日勉強を続けている。"
WRITTEN = "Written by the learner?"
CLOCK_AHEAD = "Answered while the clock was ahead?"
NEVER_ANSWERED = "Never answered?"

_ORIGIN = "rationale_origin TEXT CHECK (rationale_origin IN ('model', 'dictionary', 'learner'))"
_ADDED_COLUMNS = {
    "practice_attempts": "choice_removed INTEGER CHECK (choice_removed IN (0, 1))",
    "practice_session_questions": _ORIGIN,
    "questions": _ORIGIN,
}


@pytest.fixture
def version_37(tmp_path: Path) -> Settings:
    settings = Settings(data_dir=tmp_path, api_token=AUTH_TOKEN, llm_provider="fake")
    with closing(sqlite3.connect(settings.database_path)) as connection:
        connection.executescript(_VERSION_37.read_text(encoding="utf-8"))
    return settings


def _content(connection: sqlite3.Connection) -> dict[str, list[dict[str, Any]]]:
    connection.row_factory = sqlite3.Row
    tables = [
        row[0]
        for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
    ]
    return {
        table: [
            dict(row) for row in connection.execute(f'SELECT rowid AS "row", * FROM "{table}"')
        ]
        for table in tables
    }


def _without_spaces(sql: str) -> str:
    return "".join(sql.split())


def _read_version_37(settings: Settings, read: Any) -> Any:
    with closing(sqlite3.connect(settings.database_path)) as connection:
        return read(connection)


def test_the_stored_database_has_the_schema_of_version_37(
    version_37: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _stop_at(monkeypatch, 37)
    with Database(Settings(data_dir=tmp_path / "fresh", api_token="t")).connect() as connection:
        fresh = _normalised_schema(connection)

    assert _read_version_37(version_37, _normalised_schema) == fresh


def test_the_migration_adds_three_columns_and_keeps_every_other_row_index_and_rule(
    version_37: Settings,
) -> None:
    before = _read_version_37(version_37, _content)
    schema_before = _read_version_37(version_37, _normalised_schema)

    with Database(version_37).connect() as connection:
        after = _content(connection)
        schema_after = _normalised_schema(connection)
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        assert connection.execute("PRAGMA integrity_check").fetchone()[0] == "ok"

    changed = {
        name: (old_sql, new_sql)
        for (_, name, _, old_sql), (_, _, _, new_sql) in zip(
            schema_before, schema_after, strict=True
        )
        if old_sql != new_sql
    }
    assert set(changed) == set(_ADDED_COLUMNS)
    for name, (old_sql, new_sql) in changed.items():
        # The old definition word by word, with one more column.
        added_column = f", {_ADDED_COLUMNS[name]}"
        assert new_sql.count(added_column) == 1, name
        assert _without_spaces(new_sql.replace(added_column, "")) == _without_spaces(old_sql), name

    added = after["schema_migrations"].pop()
    assert added["version"] == 38
    removed_explanations = 0
    for table, rows in after.items():
        column = _ADDED_COLUMNS[table].split()[0] if table in _ADDED_COLUMNS else None
        assert len(rows) == len(before[table]), table
        for old, new in zip(before[table], rows, strict=True):
            if column is not None:
                new.pop(column)
            if table in {"questions", "practice_session_questions"} and old["rationale"] != new["rationale"]:
                assert new.pop("rationale") is None
                assert old.pop("rationale") in {
                    "Selected from the extracted JLPT source.",
                    "Qwen inferred the answer from the visible stem and choices.",
                }
                removed_explanations += 1
            assert new == old, table
    # Two questions, and their copies in both practices.
    assert removed_explanations == 6


def test_a_fresh_database_gets_the_same_schema_and_the_migration_runs_once(
    version_37: Settings, tmp_path: Path
) -> None:
    with Database(version_37).connect() as connection:
        upgraded = _normalised_schema(connection)
        connection.execute("UPDATE schema_migrations SET applied_at = 'kept' WHERE version = 38")
        rows = {table: _rows(connection, table) for table in ("questions", "practice_attempts")}
    with Database(version_37).connect() as connection:
        assert connection.execute(
            "SELECT applied_at FROM schema_migrations WHERE version = 38"
        ).fetchone()[0] == "kept"
        assert {table: _rows(connection, table) for table in rows} == rows

    with Database(Settings(data_dir=tmp_path / "fresh", api_token="t")).connect() as connection:
        assert _normalised_schema(connection) == upgraded


def test_an_old_explanation_is_the_models_unless_the_data_proves_the_dictionary(
    version_37: Settings,
) -> None:
    with Database(version_37).connect() as connection:
        questions = {
            row["question"]: (row["rationale"], row["rationale_origin"])
            for row in connection.execute("SELECT * FROM questions")
        }
        copies = {
            (row["session_id"], row["question"]): (row["rationale"], row["rationale_origin"])
            for row in connection.execute(
                "SELECT * FROM practice_session_questions ORDER BY created_at"
            )
        }

    assert questions == {
        SHOUT: ("「絶叫」的讀音是「ぜっきょう」，所以答案是 2。", "dictionary"),
        # The same sentence, but a model ran for this question.
        TICKET: ("「三百」的讀音是「さんひゃく」，所以答案是 2。", "model"),
        CAT: (None, None),
        BUSY: (None, None),
        # The learner wrote these three; nothing in the data shows it.
        RAIN: ("晴れ is the opposite of rain.", "model"),
        WRITTEN: ("The learner's own words.", "model"),
        CLOCK_AHEAD: ("Written, too.", "model"),
        NEVER_ANSWERED: ("", None),
    }
    assert {
        copy for (_, question), copy in copies.items() if question == SHOUT
    } == {("「絶叫」的讀音是「ぜっきょう」，所以答案是 2。", "dictionary")}
    # The first practice shows the words from before the learner's correction.
    assert {copy for (_, question), copy in copies.items() if question == RAIN} == {
        ("「雨」的相反是「晴れ」。", "model"),
        ("晴れ is the opposite of rain.", "model"),
    }


def test_what_was_cleared_stays_cleared_and_what_was_a_mistake_is_reviewed(
    version_37: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = create_app(
        settings=version_37,
        capture_runtime_client=TestCaptureRuntimeClient(),
        source_processing_async_jobs=False,
    )
    monkeypatch.setattr(practice_router, "utc_now", lambda: "2027-01-10T12:00:00+00:00")
    with TestClient(app) as client:
        project = client.get("/projects", headers=_HEADERS).json()["items"][0]["id"]
        mistakes = client.get(f"/projects/{project}/wrong-answers", headers=_HEADERS).json()["items"]
        summary = client.get(
            f"/projects/{project}/wrong-answers/summary", headers=_HEADERS
        ).json()

    # What version 37 itself answered for this database: these three mistakes in this order,
    # three cleared ones (SHOUT, WRITTEN and CLOCK_AHEAD) and one question missed twice.
    assert [(item["question"], item["miss_count"]) for item in mistakes] == [
        (RAIN, 1),
        (TICKET, 1),
        (CAT, 2),
    ]
    assert (summary["current_wrong_count"], summary["cleared_count"]) == (3, 3)
    assert [(miss["question"], miss["miss_count"]) for miss in summary["repeated_misses"]] == [(CAT, 2)]
    assert {(item["review_days_done"], item["is_due"]) for item in mistakes} == {(0, True)}


@pytest.mark.parametrize(
    "statement",
    [
        "UPDATE practice_attempts SET choice_removed = 2",
        "UPDATE questions SET rationale_origin = 'someone'",
        "UPDATE practice_session_questions SET rationale_origin = 'someone'",
    ],
)
def test_the_new_columns_take_only_their_own_values(version_37: Settings, statement: str) -> None:
    with pytest.raises(sqlite3.IntegrityError), Database(version_37).connect() as connection:
        connection.execute(statement)
