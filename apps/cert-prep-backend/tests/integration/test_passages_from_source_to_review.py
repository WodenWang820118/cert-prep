"""The passage of a reading question from the source to the mistakes: stored with each question,
corrected for its whole group, and copied into a practice when it starts."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cert_prep_backend.authoring.domain.models import (
    QuestionGenerationStrategy,
    QuestionSuggestion,
    SourceChunk,
)
from cert_prep_backend.authoring.infrastructure.question_jobs import _generate_fast_first_questions
from cert_prep_backend.authoring.infrastructure.question_writing import ProviderQuestionWriting
from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.bootstrap.authoring_links import question_repository
from cert_prep_backend.platform.config import Settings
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient, minimal_pdf

HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
LIBRARY = (
    "駅前の図書館は、来月から夜九時まで開くことになった。\n"
    "これまでは仕事帰りに寄れないという声が多かったためである。\n"
    "職員の数は変わらないが、自動の貸出機が二台増える予定だ。"
)
INSTRUCTION = "問題10 次の文章を読んで、答えとして最もよいものを、1・2・3・4から一つ選びなさい。"
CHOICES = "1 仕事帰りに寄れる\n2 本が増える\n3 駅が近い\n4 無料である"
FIRST_PAGE = f"{INSTRUCTION}\n{LIBRARY}"
SECOND_PAGE = f"52 図書館が夜も開くのはなぜか。\n{CHOICES}\n53 増えるものは何か。\n{CHOICES}"
CORRECTED = LIBRARY.replace("二台", "三台")


class AnsweringWriter:
    """Completes a parsed question with its first choice, as a language model would."""

    provider = "fake"
    model = "offline"

    def write_fast_first_question(
        self, _chunk: SourceChunk, candidate: QuestionSuggestion
    ) -> QuestionSuggestion:
        return replace(candidate, answer=candidate.choices[0])


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    app = create_app(
        settings=Settings(data_dir=tmp_path, api_token=AUTH_TOKEN, llm_provider="fake"),
        capture_runtime_client=TestCaptureRuntimeClient(),
        source_processing_async_jobs=False,
        background_question_jobs=False,
    )
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def booklet(client: TestClient) -> tuple[str, str]:
    """A project with a source of two pages: the passage on one, its questions on the next."""

    project_id = _post(client, "/projects", {"name": "Reading"})["id"]
    uploaded = client.post(
        f"/projects/{project_id}/sources",
        headers=HEADERS,
        files={"file": ("booklet.pdf", minimal_pdf("First page."), "application/pdf")},
    )
    source_id = uploaded.json()["id"]
    with client.app.state.database.connect() as connection:
        connection.execute("UPDATE source_chunks SET text = ?, raw_text = ?", (FIRST_PAGE,) * 2)
        connection.execute(
            """
            INSERT INTO source_chunks(
                id, project_id, source_id, page_number, chunk_index,
                text, raw_text, source_excerpt, created_at, locator_kind
            )
            VALUES ('second-page', ?, ?, 2, 1, ?, ?, '', 't0', 'page')
            """,
            (project_id, source_id, SECOND_PAGE, SECOND_PAGE),
        )
    return project_id, source_id


def _post(client: TestClient, path: str, body: dict) -> dict:
    response = client.post(path, headers=HEADERS, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def _generate(client: TestClient, booklet: tuple[str, str], limit: int) -> None:
    """Questions of the source as a language model completes them."""

    project_id, source_id = booklet
    app = client.app
    suggestions = app.state.question_writing.suggestions(
        AnsweringWriter(),
        app.state.question_sources.chunks_of(project_id, source_id),
        limit,
        QuestionGenerationStrategy.HYBRID_REASONING,
    )
    question_repository(app.state.database).append_generated_questions_and_record_count(
        project_id, source_id, suggestions
    )


def _questions(client: TestClient, project_id: str) -> dict[str, dict]:
    items = client.get(f"/projects/{project_id}/questions", headers=HEADERS).json()["items"]
    return {item["source_question_number"]: item for item in items}


def _edit(client: TestClient, project_id: str, question: dict, body: dict) -> dict:
    response = client.patch(
        f"/projects/{project_id}/questions/{question['id']}", headers=HEADERS, json=body
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_a_passage_on_an_earlier_page_is_stored_with_every_question_of_its_group(
    client: TestClient, booklet: tuple[str, str]
) -> None:
    _generate(client, booklet, 10)
    questions = _questions(client, booklet[0])

    assert set(questions) == {"52", "53"}
    assert {item["passage"] for item in questions.values()} == {LIBRARY}
    assert {item["group_prompt"] for item in questions.values()} == {INSTRUCTION}
    assert len({item["group_key"] for item in questions.values()}) == 1


def test_the_background_job_of_one_page_finds_the_passage_on_the_page_before(
    client: TestClient, booklet: tuple[str, str]
) -> None:
    chunk = client.app.state.question_sources.chunk_with_exam_content(*booklet, "second-page")

    questions = _generate_fast_first_questions(
        AnsweringWriter(), chunk, 1, QuestionGenerationStrategy.HYBRID_REASONING,
        writing=ProviderQuestionWriting(),
    )

    assert [question.passage for question in questions] == [LIBRARY]


def test_the_questions_read_and_left_out_are_counted_in_the_log(
    client: TestClient, booklet: tuple[str, str], caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level("INFO"):
        client.app.state.question_sources.chunks_of(*booklet)

    assert "Read 2 questions from the pages; not certain and left out, by reason: {}" in caplog.messages


def test_a_correction_reaches_the_group_and_the_questions_that_come_later(
    client: TestClient, booklet: tuple[str, str]
) -> None:
    project_id, _ = booklet
    _generate(client, booklet, 1)
    first = _questions(client, project_id)["52"]
    assert _edit(client, project_id, first, {"passage": CORRECTED})["passage"] == CORRECTED

    _generate(client, booklet, 10)
    questions = _questions(client, project_id)
    assert {number: item["passage"] for number, item in questions.items()} == {
        "52": CORRECTED,
        "53": CORRECTED,
    }

    again = CORRECTED.replace("九時", "八時")
    _edit(client, project_id, questions["53"], {"passage": again})
    assert {item["passage"] for item in _questions(client, project_id).values()} == {again}


def test_a_passage_is_taken_away_or_added_for_one_question(
    client: TestClient, booklet: tuple[str, str]
) -> None:
    project_id, _ = booklet
    _generate(client, booklet, 10)
    questions = _questions(client, project_id)

    assert _edit(client, project_id, questions["52"], {"passage": None})["passage"] is None
    assert _edit(client, project_id, questions["53"], {"question": "何か。"})["passage"] == LIBRARY
    assert _edit(client, project_id, questions["52"], {"passage": CORRECTED})["passage"] == CORRECTED
    assert _questions(client, project_id)["53"]["passage"] == LIBRARY
    assert _edit(client, project_id, questions["52"], {"passage": " \n"})["passage"] is None


@pytest.mark.parametrize("stored", [1, 2])
def test_a_passage_added_to_one_question_is_not_given_to_a_later_one(
    client: TestClient, booklet: tuple[str, str], stored: int
) -> None:
    project_id, source_id = booklet
    with client.app.state.database.connect() as connection:
        connection.execute(
            "UPDATE source_chunks SET text = text || ?, raw_text = raw_text || ? WHERE id = ?",
            (*(f"\n54 職員の数はどうなるか。\n{CHOICES}",) * 2, "second-page"),
        )
    _generate(client, booklet, stored)
    first = _questions(client, project_id)["52"]
    _edit(client, project_id, first, {"passage": None})
    _edit(client, project_id, first, {"passage": CORRECTED})

    _generate(client, booklet, 10)

    questions = _questions(client, project_id)
    assert {number: item["passage"] for number, item in questions.items()} == {
        "52": CORRECTED,
        "53": LIBRARY,
        "54": LIBRARY,
    }


def test_a_question_that_moves_to_another_group_changes_neither_group(
    client: TestClient, booklet: tuple[str, str]
) -> None:
    project_id, source_id = booklet
    _generate(client, booklet, 1)
    first = _questions(client, project_id)["52"]
    moved = _post(
        client,
        f"/projects/{project_id}/questions",
        {
            "question": "Which one?",
            "choices": ["A", "B"],
            "source_question_number": "a",
            "source_id": source_id,
            "chunk_id": first["chunk_id"],
            "group_key": "another",
            "passage": LIBRARY,
        },
    )
    text = "まったく別の文章である。"
    _edit(client, project_id, moved, {"group_key": first["group_key"], "passage": text})
    _generate(client, booklet, 10)

    questions = _questions(client, project_id)
    assert {number: item["passage"] for number, item in questions.items()} == {
        "a": text,
        "52": LIBRARY,
        "53": LIBRARY,
    }

    _edit(client, project_id, questions["52"], {"group_key": "third", "passage": CORRECTED})
    questions = _questions(client, project_id)
    assert (questions["52"]["passage"], questions["53"]["passage"]) == (CORRECTED, LIBRARY)


def test_a_correction_stays_within_its_source_and_its_group(
    client: TestClient, booklet: tuple[str, str]
) -> None:
    project_id, _ = booklet
    _generate(client, booklet, 1)
    stored = _questions(client, project_id)["52"]
    by_hand = {"question": "Which one?", "choices": ["A", "B"], "passage": LIBRARY}
    _post(client, f"/projects/{project_id}/questions", {**by_hand, "source_question_number": "a"})
    _post(
        client,
        f"/projects/{project_id}/questions",
        {
            **by_hand,
            "source_question_number": "b",
            "source_id": stored["source_id"],
            "chunk_id": stored["chunk_id"],
            "group_key": "another",
        },
    )

    _edit(client, project_id, stored, {"passage": CORRECTED})

    questions = _questions(client, project_id)
    assert (questions["a"]["passage"], questions["b"]["passage"]) == (LIBRARY, LIBRARY)


def test_a_practice_keeps_the_passage_it_started_with(
    client: TestClient, booklet: tuple[str, str]
) -> None:
    project_id, source_id = booklet
    _generate(client, booklet, 10)
    sessions = f"/projects/{project_id}/practice-sessions"
    session = _post(client, sessions, {"mode": "full_source", "source_id": source_id})
    assert [item["passage"] for item in session["questions"]] == [LIBRARY, LIBRARY]

    question = _questions(client, project_id)["52"]
    _edit(client, project_id, question, {"passage": CORRECTED})
    for item in session["questions"]:
        _post(
            client,
            f"{sessions}/{session['id']}/attempts",
            {"question_id": item["id"], "selected_answer": item["choices"][3]},
        )

    read = client.get(f"{sessions}/{session['id']}", headers=HEADERS).json()
    mistakes = client.get(f"/projects/{project_id}/wrong-answers", headers=HEADERS).json()["items"]
    assert [item["passage"] for item in read["questions"]] == [LIBRARY, LIBRARY]
    assert [item["passage"] for item in mistakes] == [LIBRARY, LIBRARY]
    retry = _post(
        client,
        sessions,
        {"mode": "review_retry", "wrong_attempt_ids": [mistakes[0]["attempt_id"]]},
    )
    assert [item["passage"] for item in retry["questions"]] == [LIBRARY]


def test_nothing_of_a_passage_stays_when_its_project_is_deleted(
    client: TestClient, booklet: tuple[str, str]
) -> None:
    project_id, source_id = booklet
    _generate(client, booklet, 10)
    _post(
        client,
        f"/projects/{project_id}/practice-sessions",
        {"mode": "full_source", "source_id": source_id},
    )

    assert client.delete(f"/projects/{project_id}", headers=HEADERS).status_code == 204

    with client.app.state.database.connect() as connection:
        tables = [
            row[0]
            for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        ]
        rows = [
            str(tuple(row)) for table in tables for row in connection.execute(f'SELECT * FROM "{table}"')
        ]
    assert not [row for row in rows if "図書館" in row]
