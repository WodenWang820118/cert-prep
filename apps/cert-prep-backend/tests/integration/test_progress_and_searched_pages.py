"""The progress of a request for questions, and the exam pages it does not ask for again, from the
API down to the database. All text is invented."""

from __future__ import annotations

import json
import re

from fastapi.testclient import TestClient
import pytest

import conftest
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient, minimal_pdf
from llm_test_fakes import RecordingOllamaClient
from cert_prep_backend.ai_providers.infrastructure.ollama_transport import OllamaProvider
from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings

HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
READ = "Mondai 1 Choose the correct lamp.\n{n} Which lamp is on shelf {n}?\n1 red\n2 green\n3 blue\n4 grey"
UNREAD = "Choose one. Which lamp is on shelf {n}? alpha{n} | beta{n} | gamma{n} | delta{n}"
NOTES = "The old mill stands by the river, and mill {n} is the youngest."


class ShelfModel(RecordingOllamaClient):
    """Finds the one question of each page it is shown, and says nothing more to add after it."""

    def __init__(self) -> None:
        super().__init__(models=["qwen3.5:4b"])
        self.before_reply = lambda _shelf: None

    def chat(self, **kwargs) -> dict:
        super().chat(**kwargs)
        prompt = kwargs["messages"][-1]["content"]
        shelf = int(re.findall(r"(?:shelf|mill) (\d+)", prompt)[-1])
        reply = self.before_reply(shelf)
        if reply is None:
            reply = self._reply(prompt, shelf)
        return {"message": {"content": reply if isinstance(reply, str) else json.dumps(reply)}}

    @staticmethod
    def _reply(prompt: str, shelf: int) -> dict:
        if "[[chunk_id:" not in prompt:
            return {"answer": "1", "rationale": "It says so.", "confidence": 0.9}
        if "supplemental pass" in prompt or f"alpha{shelf}" not in prompt:
            return {"items": []}
        return {"items": [{
            "citation_page": int(re.findall(r"page:(\d+)", prompt)[-1]),
            "question": f"Which lamp is on shelf {shelf}?",
            "choices": [f"{name}{shelf}" for name in ("alpha", "beta", "gamma", "delta")],
            "answer": f"alpha{shelf}",
            "source_excerpt": f"Which lamp is on shelf {shelf}?",
            "confidence": 0.9,
        }]}


class Library:
    """One source of these pages, and what a learner asks about it."""

    def __init__(self, client: TestClient, model: ShelfModel) -> None:
        self.client, self.model = client, model
        project = client.post("/projects", headers=HEADERS, json={"name": "Lamps"}).json()["id"]
        files = {"file": ("lamps.pdf", minimal_pdf("Synthetic."), "application/pdf")}
        sources = f"/projects/{project}/sources"
        source = client.post(sources, headers=HEADERS, files=files).json()["id"]
        self.questions_path = f"/projects/{project}/questions"
        self.path = f"{sources}/{source}/question-generations"

    def ask(self, limit: int = 50) -> tuple[dict, list[int]]:
        """The ended request, and the shelves that the model was asked about."""

        before = len(self.model.chat_calls)
        payload = {"limit": limit, "strategy": "hybrid_reasoning"}
        request = self.client.post(self.path, headers=HEADERS, json=payload).json()
        prompts = [call["messages"][-1]["content"] for call in self.model.chat_calls[before:]]
        return request, [int(re.findall(r"(?:shelf|mill) (\d+)", text)[-1]) for text in prompts]

    def unfinished(self) -> list[dict]:
        return self.client.get(self.path, headers=HEADERS).json()["items"]

    def questions(self) -> list[dict]:
        return self.client.get(self.questions_path, headers=HEADERS).json()["items"]

    def sql(self, statement: str, *values: object) -> list[tuple]:
        with self.client.app.state.database.connect() as connection:
            return [tuple(row) for row in connection.execute(statement, values).fetchall()]

    def searched_pages(self) -> list[int]:
        return [page for (page,) in self.sql(
            "SELECT page_number FROM searched_pages JOIN source_chunks AS chunk"
            " ON chunk.id = searched_pages.chunk_id ORDER BY page_number"
        )]


@pytest.fixture
def library(tmp_path, monkeypatch):
    clients: list[TestClient] = []

    def of_pages(*pages: str) -> Library:
        texts = [page.format(n=number) for number, page in enumerate(pages, start=1)]
        monkeypatch.setattr(conftest, "_fake_source_pages", lambda *_args: texts)
        model = ShelfModel()
        client = TestClient(create_app(
            settings=Settings(
                data_dir=tmp_path, api_token=AUTH_TOKEN, reading_solver_enabled=False,
                question_jobs_on_upload=False,
            ),
            llm_provider=OllamaProvider("http://127.0.0.1:11434", "qwen3.5:4b", 1, client=model),
            capture_runtime_client=TestCaptureRuntimeClient(),
            source_processing_async_jobs=False,
            background_question_jobs=False,
        ))
        clients.append(client.__enter__())
        return Library(client, model)

    yield of_pages
    for client in clients:
        client.__exit__(None, None, None)


def test_a_further_request_leaves_out_the_pages_that_were_answered(library) -> None:
    lamps = library(UNREAD, UNREAD, READ)
    first, asked = lamps.ask()
    assert (first["generated_count"], first["pages_done"], first["pages_total"]) == (3, 3, 3)
    # One call for the answer, and two for each page.
    assert asked == [3, 1, 1, 2, 2]
    assert lamps.searched_pages() == [1, 2]

    second, asked = lamps.ask()
    assert asked == []
    assert (second["status"], second["generated_count"]) == ("succeeded", 0)
    assert (second["pages_done"], second["pages_total"]) == (0, 0)
    assert len(lamps.questions()) == 3


def test_the_numbers_are_stored_while_the_model_works(library) -> None:
    lamps = library(UNREAD, UNREAD, READ)
    seen: list[tuple[int, str, int, int]] = []

    def look(shelf: int) -> None:
        (request,) = lamps.unfinished()
        seen.append((shelf, request["status"], request["pages_done"], request["pages_total"]))

    lamps.model.before_reply = look
    lamps.ask()
    assert list(dict.fromkeys(seen)) == [
        (3, "running", 0, 3), (1, "running", 1, 3), (2, "running", 2, 3)
    ]
    # An ended request is not among the unfinished ones.
    assert lamps.unfinished() == []


def test_the_unfinished_requests_are_those_of_a_source_that_exists(library) -> None:
    lamps = library(UNREAD)
    gone = re.sub(r"sources/[^/]+", "sources/gone", lamps.path)
    assert lamps.client.get(gone, headers=HEADERS).status_code == 404


def test_a_canceled_request_says_so_and_leaves_every_page_open(library) -> None:
    lamps = library(UNREAD, UNREAD)

    def cancel(shelf: int) -> None:
        if shelf == 2:
            (request,) = lamps.unfinished()
            lamps.client.delete(f"{lamps.path}/{request['id']}", headers=HEADERS)
            # The model still answers, and a page that is loaded now sees the state.
            assert [item["status"] for item in lamps.unfinished()] == ["cancel_requested"]

    lamps.model.before_reply = cancel
    request, _ = lamps.ask()
    assert request["status"] == "canceled"
    assert lamps.searched_pages() == []
    assert lamps.questions() == []

    lamps.model.before_reply = lambda _shelf: None
    _, asked = lamps.ask()
    assert asked == [1, 1, 2, 2]
    assert lamps.searched_pages() == [1, 2]
    assert len(lamps.questions()) == 2


def test_the_pages_are_stored_with_the_questions_or_not_at_all(library, monkeypatch) -> None:
    lamps = library(UNREAD, UNREAD)
    with lamps.client.app.state.database.connect() as connection:
        connection.execute(
            "CREATE TRIGGER no_question BEFORE INSERT ON questions"
            " BEGIN SELECT RAISE(ABORT, 'the disk is full'); END"
        )
    request, _ = lamps.ask()
    assert request["status"] == "failed"
    assert lamps.searched_pages() == []

    lamps.sql("DROP TRIGGER no_question")
    request, asked = lamps.ask()
    assert (request["generated_count"], asked) == (2, [1, 1, 2, 2])


def test_only_the_page_that_the_model_did_not_answer_is_asked_for_again(library) -> None:
    lamps = library(UNREAD, UNREAD)
    lamps.model.before_reply = lambda shelf: "no JSON" if shelf == 1 else None
    first, _ = lamps.ask()
    assert (first["status"], first["generated_count"]) == ("succeeded", 1)
    # The numbers tell that a page is missing.
    assert (first["pages_done"], first["pages_total"]) == (1, 2)
    assert lamps.searched_pages() == [2]

    lamps.model.before_reply = lambda _shelf: None
    second, asked = lamps.ask()
    assert (second["generated_count"], asked) == (1, [1, 1])


def test_a_corrected_page_is_asked_for_again(library) -> None:
    lamps = library(UNREAD, UNREAD)
    lamps.ask()
    lamps.sql(
        "UPDATE source_chunks SET raw_text = raw_text || ' A new word.' WHERE page_number = 1"
    )
    _, asked = lamps.ask()
    assert set(asked) == {1}
    _, asked = lamps.ask()
    assert asked == []


def test_a_page_that_goes_while_the_model_works_does_not_fail_the_request(library) -> None:
    lamps = library("Choose one. This page about shelf {n} is torn.", UNREAD)

    def drop_the_first_page(shelf: int) -> None:
        if shelf == 2:
            lamps.sql("DELETE FROM source_chunks WHERE page_number = 1")

    lamps.model.before_reply = drop_the_first_page
    request, _ = lamps.ask()
    assert (request["status"], request["generated_count"]) == ("succeeded", 1)
    assert lamps.searched_pages() == [2]


def test_notes_are_asked_for_by_every_request(library) -> None:
    lamps = library(NOTES, NOTES)
    for _ in range(2):
        request, asked = lamps.ask()
        assert asked == [2]
        assert (request["pages_done"], request["pages_total"]) == (2, 2)
    assert lamps.searched_pages() == []


def test_a_request_that_starts_again_counts_from_the_beginning(library) -> None:
    lamps = library(UNREAD)
    lamps.ask()
    lamps.sql(
        "UPDATE manual_question_generations SET status = 'running', phase = 'generating',"
        " cancellable = 1, pages_done = 7, pages_total = 9"
    )
    seen: list[tuple[int, int]] = []

    def look(_shelf: int) -> None:
        (request,) = lamps.unfinished()
        seen.append((request["pages_done"], request["pages_total"]))

    lamps.sql("DELETE FROM searched_pages")
    lamps.model.before_reply = look
    app = lamps.client.app
    app.state.question_job_scheduler.recover_jobs(app.state.database)
    assert set(seen) == {(0, 1)}
