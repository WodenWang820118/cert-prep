from __future__ import annotations

import json

import pytest

from cert_prep_backend.authoring.domain.models import QuestionSuggestion
from cert_prep_backend.bootstrap.authoring_links import (
    bind_source_question_count,
    question_repository,
)
from cert_prep_backend.authoring.infrastructure import question_generation_jobs
from cert_prep_backend.authoring.infrastructure import repository as questions_repository

from test_question_job_attribution import _source_chunk
from cert_prep_backend.bootstrap.study_projects import authoring_projects
from cert_prep_backend.authoring.infrastructure.sources import SourceLibraryQuestionSources
from cert_prep_backend.bootstrap.source_library_links import source_repository


def _full_suggestion(chunk: dict) -> QuestionSuggestion:
    return QuestionSuggestion(
        chunk_id=chunk["id"],
        question="Which word fits?",
        choices=["A one", "B two", "C three"],
        answer="B two",
        answer_key_source="source",
        rationale="Because B.",
        citation_page=chunk["page_number"],
        source_excerpt="excerpt text",
        confidence=0.75,
        source_order=7,
        source_question_number="Q7",
        item_kind="grouped_question",
        group_key="group-1",
        group_prompt="Read the passage.",
        passage="The library stays open later.",
    )


def _create_via_source_generation(db, project_id, source_id, suggestions):
    return question_repository(db).append_generated_questions_and_record_count(
        project_id, source_id, suggestions
    )


def _create_via_job_path(db, project_id, source_id, suggestions):
    job = question_generation_jobs.enqueue_chunk_job(
        db,
        project_id=project_id,
        source_id=source_id,
        chunk_id=suggestions[0].chunk_id,
        page_number=suggestions[0].citation_page,
        strategy="hybrid_reasoning",
        provider="p",
        model="m",
        projects=authoring_projects(db),
        sources=SourceLibraryQuestionSources(source_repository(db)),
    )
    question_generation_jobs.mark_running(db, job.id)
    question_generation_jobs.begin_commit(db, job.id)
    return questions_repository.append_generated_questions_and_complete_job(
        db,
        question_count=bind_source_question_count(db),
        job_id=job.id,
        project_id=project_id,
        source_id=source_id,
        suggestions=suggestions,
        effective_provider="p",
        effective_model="m",
        fallback_reason=None,
        projects=authoring_projects(db),
    )


@pytest.mark.parametrize("create", [_create_via_source_generation, _create_via_job_path])
def test_generated_question_insert_persists_every_column(client, auth_headers, create) -> None:
    db = client.app.state.database
    project_id, source_id, chunk = _source_chunk(client, auth_headers)
    full = _full_suggestion(chunk)
    sparse = QuestionSuggestion(
        chunk_id=chunk["id"],
        question="Sparse?",
        choices=["A", "B"],
        answer="A",
        answer_key_source="ai_inferred",
        rationale="r",
        citation_page=chunk["page_number"],
        source_excerpt="s",
    )

    created = create(db, project_id, source_id, [full, sparse])
    assert len(created) == 2

    with db.connect() as connection:
        rows = {
            row["question"]: dict(row)
            for row in connection.execute(
                "SELECT * FROM questions WHERE project_id = ?", (project_id,)
            ).fetchall()
        }

    stored = rows["Which word fits?"]
    assert stored["created_at"] and stored["created_at"] == stored["updated_at"]
    stored_values = {
        key: value for key, value in stored.items() if key not in {"id", "created_at", "updated_at"}
    }
    assert stored_values == {
        "project_id": project_id,
        "source_id": source_id,
        "chunk_id": chunk["id"],
        "question": "Which word fits?",
        "choices_json": json.dumps(["A one", "B two", "C three"]),
        "answer": "B two",
        "answer_key_source": "source",
        "rationale": "Because B.",
        "rationale_origin": "model",
        "citation_page": chunk["page_number"],
        "source_excerpt": "excerpt text",
        "confidence": 0.75,
        "source_order": 7,
        "source_question_number": "Q7",
        "item_kind": "grouped_question",
        "group_key": "group-1",
        "group_prompt": "Read the passage.",
        "passage": "The library stays open later.",
        # Columns the INSERT leaves to their schema defaults.
        "citation_locator_kind": "page",
        "citation_start_ms": None,
        "citation_end_ms": None,
    }
    assert stored["id"] in {authored_question.id for authored_question in created}

    default = rows["Sparse?"]
    assert default["source_order"] == 2  # falls back to the 1-based position
    assert default["confidence"] is None
    assert default["source_question_number"] is None
    assert default["group_key"] is None
    assert default["group_prompt"] is None
    assert default["passage"] is None
    assert default["item_kind"] == "unknown"
