"""Where a question's explanation comes from, for every way it is written or changed."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient
import pytest

from cert_prep_backend.ai_providers.infrastructure.ollama_transport import OllamaProvider
from cert_prep_backend.authoring.domain.models import QuestionSuggestion, SourceChunk
from cert_prep_backend.authoring.infrastructure.ollama_question_writer import OllamaQuestionWriter
from cert_prep_backend.authoring.infrastructure.reasoning_parser import admit_reasoning_item
from cert_prep_backend.bootstrap.authoring_links import question_repository
from cert_prep_contracts.questions import RationaleOrigin
from llm_test_fakes import RecordingOllamaClient
from practice_test_support import (
    _answer,
    _create_manual_question,
    _create_project,
    _generate_playable_question,
    _upload_source,
)

EXCERPT = "1 Which widget is correct? 1 alpha 2 beta 3 gamma 4 delta"
CHUNK = SourceChunk(id="chunk", page_number=1, text=EXCERPT, source_excerpt=EXCERPT)


def _reasoned(**fields) -> QuestionSuggestion:
    admission = admit_reasoning_item(
        {
            "question": "Which widget is correct?",
            "choices": ["1 alpha", "2 beta", "3 gamma", "4 delta"],
            "answer": "2 beta",
            "confidence": 0.8,
            "chunk_id": "chunk",
            "source_question_number": "1",
            "source_excerpt": EXCERPT,
            **fields,
        },
        {1: CHUNK},
        {"chunk": CHUNK},
    )
    assert isinstance(admission, QuestionSuggestion), admission
    return admission


def _completed(reply: dict) -> QuestionSuggestion:
    model = OllamaProvider(
        "http://127.0.0.1:11434",
        "qwen3.5:4b",
        1,
        client=RecordingOllamaClient(models=["qwen3.5:4b"], chat_content=json.dumps(reply)),
    )
    candidate = QuestionSuggestion(
        chunk_id="chunk",
        question="Which widget is correct?",
        choices=["1 alpha", "2 beta"],
        answer="",
        answer_key_source="manual",
        rationale="",
        citation_page=1,
        source_excerpt=EXCERPT,
    )
    assert candidate.rationale_origin is None
    completed = OllamaQuestionWriter(model).write_fast_first_question(CHUNK, candidate)
    assert completed is not None
    return completed


@pytest.mark.parametrize(
    "rationale",
    ["Beta is the widget.", "<think>Alpha?\nNo.</think> Beta is the widget.", None, "", "<think>So.</think>"],
)
def test_what_the_model_writes_is_the_models_and_nothing_stands_in_for_what_it_does_not_write(
    rationale: str | None,
) -> None:
    written = rationale is not None and rationale.endswith("Beta is the widget.")
    reasoned = _reasoned(**({} if rationale is None else {"rationale": rationale}))

    assert reasoned.rationale == ("Beta is the widget." if written else "")
    assert reasoned.rationale_origin is (RationaleOrigin.MODEL if written else None)

    completed = _completed({"answer": "2", "confidence": 0.8, "rationale": rationale})
    assert completed.answer == "2 beta"
    assert completed.rationale == ("Beta is the widget." if written else "")
    assert completed.rationale_origin is (RationaleOrigin.MODEL if written else None)


def test_a_question_the_model_did_not_explain_is_stored_without_one_and_can_be_practised(
    client: TestClient, auth_headers
) -> None:
    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)
    chunk = client.get(
        f"/projects/{project_id}/sources/{source_id}/chunks", headers=auth_headers
    ).json()["items"][0]
    suggestion = _reasoned()
    question_repository(client.app.state.database).append_generated_questions_and_record_count(
        project_id,
        source_id,
        [QuestionSuggestion(**{**_fields(suggestion), "chunk_id": chunk["id"]})],
    )

    (question,) = client.get(f"/projects/{project_id}/questions", headers=auth_headers).json()["items"]
    assert (question["rationale"], question["rationale_origin"]) == (None, None)
    session = client.post(
        f"/projects/{project_id}/practice-sessions", headers=auth_headers, json={}
    ).json()
    assert session["question_ids"] == [question["id"]]


def _fields(suggestion: QuestionSuggestion) -> dict:
    return {name: getattr(suggestion, name) for name in suggestion.__slots__}


def test_only_new_words_make_an_explanation_the_learners(client: TestClient, auth_headers) -> None:
    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)
    question = _generate_playable_question(client, auth_headers, project_id, source_id)
    assert question["rationale_origin"] == "model"

    def edit(**changes) -> tuple[str | None, str | None]:
        response = client.patch(
            f"/projects/{project_id}/questions/{question['id']}", headers=auth_headers, json=changes
        )
        assert response.status_code == 200
        edited = response.json()
        return edited["rationale"], edited["rationale_origin"]

    # The editor sends the explanation with every change, trimmed.
    assert edit(question="Corrected?")[1] == "model"
    assert edit(answer=question["answer"], rationale=question["rationale"].strip())[1] == "model"
    assert edit(rationale="My own words.") == ("My own words.", "learner")
    assert edit(question="Corrected again?", rationale="My own words.")[1] == "learner"
    assert edit(answer="Ignore the cited source") == ("My own words.", "learner")
    assert edit(rationale=" ")[1] is None


def test_an_explanation_goes_with_the_answer_it_argued_for(client: TestClient, auth_headers) -> None:
    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)
    question = _generate_playable_question(client, auth_headers, project_id, source_id)
    assert question["rationale_origin"] == "model"

    edited = client.patch(
        f"/projects/{project_id}/questions/{question['id']}",
        headers=auth_headers,
        json={"answer": "Ignore the cited source", "rationale": question["rationale"]},
    ).json()

    assert edited["answer"] == "Ignore the cited source"
    assert (edited["rationale"], edited["rationale_origin"]) == (None, None)


def test_a_question_written_by_hand_has_the_learners_explanation_or_none(
    client: TestClient, auth_headers
) -> None:
    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)

    written = _create_manual_question(client, auth_headers, project_id, source_id)
    bare = _create_manual_question(client, auth_headers, project_id, source_id, rationale=None)

    assert (written["rationale_origin"], bare["rationale_origin"]) == ("learner", None)


def test_a_practice_keeps_the_origin_with_the_words_it_shows(client: TestClient, auth_headers) -> None:
    project_id = _create_project(client, auth_headers)
    source_id = _upload_source(client, auth_headers, project_id)
    question = _generate_playable_question(client, auth_headers, project_id, source_id)
    session = client.post(
        f"/projects/{project_id}/practice-sessions", headers=auth_headers, json={}
    ).json()
    _answer(client, auth_headers, project_id, session["id"], question["id"], "Ignore the cited source")

    def shown() -> set[tuple[str, str]]:
        (asked,) = client.get(
            f"/projects/{project_id}/practice-sessions/{session['id']}", headers=auth_headers
        ).json()["questions"]
        (mistake,) = client.get(
            f"/projects/{project_id}/wrong-answers", headers=auth_headers
        ).json()["items"]
        return {(item["rationale"], item["rationale_origin"]) for item in (asked, mistake)}

    assert shown() == {(question["rationale"], "model")}
    client.patch(
        f"/projects/{project_id}/questions/{question['id']}",
        headers=auth_headers,
        json={"rationale": "My own words."},
    )
    assert shown() == {(question["rationale"], "model")}

    # Correcting the key copies the explanation into the practices that asked the question.
    client.post(
        f"/projects/{project_id}/practice-questions/{question['id']}/regrade", headers=auth_headers
    )
    assert shown() == {("My own words.", "learner")}
