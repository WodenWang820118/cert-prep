"""What the service says of a file it does not take, or has already. All files are invented."""

from __future__ import annotations

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient, minimal_pdf
from password_pdf import password_pdf

HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
LAMPS = minimal_pdf("Lamps stand on shelves.")


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    settings = Settings(
        data_dir=tmp_path,
        api_token=AUTH_TOKEN,
        llm_provider="fake",
        max_page_source_upload_bytes=1024 * 1024,
    )
    with TestClient(
        create_app(
            settings=settings,
            capture_runtime_client=TestCaptureRuntimeClient(),
            source_processing_async_jobs=False,
            background_question_jobs=False,
        )
    ) as test_client:
        yield test_client


def _project(client: TestClient, name: str = "Lamps") -> str:
    return client.post("/projects", headers=HEADERS, json={"name": name}).json()["id"]


def _add(client: TestClient, project_id: str, content: bytes, filename: str = "lamps.pdf", **data):
    return client.post(
        f"/projects/{project_id}/sources",
        headers=HEADERS,
        files={"file": (filename, content, "application/pdf")},
        data=data,
    )


def _sources(client: TestClient, project_id: str) -> list[dict]:
    return client.get(f"/projects/{project_id}/sources", headers=HEADERS).json()["items"]


@pytest.mark.parametrize("path", ["sources", "capture-reviews"])
def test_a_pdf_with_a_password_says_so_and_what_to_do(client: TestClient, path: str) -> None:
    project_id = _project(client)

    refused = client.post(
        f"/projects/{project_id}/{path}",
        headers=HEADERS | {"X-Cert-Prep-Operation-Id": "locked"},
        files={"file": ("locked.pdf", password_pdf(), "application/pdf")},
    )
    operation = client.get(
        f"/projects/{project_id}/source-operations/locked", headers=HEADERS
    ).json()

    assert refused.status_code == 422
    assert refused.json() == {
        "code": "source_password_protected",
        "message": "This PDF is protected with a password. "
        "Save a copy without the password, then add that copy.",
    }
    assert operation["status"] == "failed"
    assert _sources(client, project_id) == []


@pytest.mark.parametrize("path", ["sources", "capture-reviews"])
def test_a_file_that_is_too_large_names_the_limit_in_megabytes(
    client: TestClient, path: str
) -> None:
    project_id = _project(client)

    refused = client.post(
        f"/projects/{project_id}/{path}",
        headers=HEADERS,
        files={"file": ("long.pdf", b"%PDF-" + b"x" * 1024 * 1024, "application/pdf")},
    )

    assert refused.status_code == 422
    assert refused.json() == {
        "code": "source_too_large",
        "message": "This file is too large. The limit is 1 MB. Split it into smaller files.",
        "details": {"limit_mb": 1},
    }


def test_the_same_file_is_refused_with_the_source_that_has_it(client: TestClient) -> None:
    project_id = _project(client)
    added = _add(client, project_id, LAMPS).json()

    refused = _add(client, project_id, LAMPS, "copy.pdf")

    assert refused.status_code == 409
    assert refused.json() == {
        "code": "source_already_added",
        "message": 'This file is already in the project as "lamps.pdf".',
        "details": {"source_id": added["id"], "filename": "lamps.pdf"},
    }
    assert [source["id"] for source in _sources(client, project_id)] == [added["id"]]


def test_of_two_uploads_of_the_same_file_at_a_time_one_is_added(client: TestClient) -> None:
    project_id = _project(client)

    with ThreadPoolExecutor() as uploads:
        answers = list(
            uploads.map(lambda name: _add(client, project_id, LAMPS, name), ["a.pdf", "b.pdf"])
        )

    assert sorted(answer.status_code for answer in answers) == [201, 409]
    assert len(_sources(client, project_id)) == 1


def test_the_same_file_is_added_once_more_when_the_learner_wants_it(client: TestClient) -> None:
    project_id = _project(client)
    _add(client, project_id, LAMPS)

    again = _add(client, project_id, LAMPS, "copy.pdf", allow_same_file="true")

    assert again.status_code == 201
    assert {source["filename"] for source in _sources(client, project_id)} == {
        "lamps.pdf",
        "copy.pdf",
    }


def test_another_project_or_other_content_is_no_copy(client: TestClient) -> None:
    project_id = _project(client)
    _add(client, project_id, LAMPS)

    assert _add(client, _project(client, "Shelves"), LAMPS).status_code == 201
    assert _add(client, project_id, minimal_pdf("Lamps hang.")).status_code == 201


@pytest.mark.parametrize(
    ("status", "is_refused"),
    [
        ("processing", True),
        ("ready", True),
        ("no_text_detected", True),
        ("cancel_requested", False),
        ("canceled", False),
        ("extraction_failed", False),
        ("transcription_failed", False),
    ],
)
def test_only_a_source_that_came_in_stops_the_same_file(
    client: TestClient, status: str, is_refused: bool
) -> None:
    project_id = _project(client)
    source_id = _add(client, project_id, LAMPS).json()["id"]
    with client.app.state.database.connect() as connection:
        connection.execute("UPDATE sources SET status = ? WHERE id = ?", (status, source_id))

    assert _add(client, project_id, LAMPS).status_code == (409 if is_refused else 201)


def test_the_operation_of_a_refused_copy_says_why(client: TestClient) -> None:
    project_id = _project(client)
    _add(client, project_id, LAMPS)
    client.post(
        f"/projects/{project_id}/sources",
        headers={**HEADERS, "X-Cert-Prep-Operation-Id": "copy"},
        files={"file": ("copy.pdf", LAMPS, "application/pdf")},
    )

    operation = client.get(
        f"/projects/{project_id}/source-operations/copy", headers=HEADERS
    ).json()

    assert (operation["status"], operation["error"]) == (
        "failed",
        'This file is already in the project as "lamps.pdf".',
    )
