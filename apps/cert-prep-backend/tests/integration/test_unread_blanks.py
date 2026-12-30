"""A question whose blanks were not read, from the page to the practice. All text is invented."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient
import pytest

import conftest
from conftest import AUTH_TOKEN, TestCaptureRuntimeClient, minimal_pdf
from llm_test_fakes import RecordingOllamaClient
from cert_prep_backend.ai_providers.infrastructure.ollama_transport import OllamaProvider
from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings

HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
CHOICES = "1 池の\n2 白い\n3 鳥が\n4 そばで"
PAGES = [
    "問題5 次の文の( )に入れるのに最もよいものを、1・2・3・4から一つ選びなさい。\n"
    f"35 雨が( )出かけた。\n{CHOICES}\n"
    "問題6 次の文の★に入る最もよいものを、1・2・3・4から一つ選びなさい。\n"
    f"36 朝の公園では\n★\n楽しそうに歌っている。\n{CHOICES}",
    # Its choices have letters, so a model reads it. The instruction stands on the page before.
    "37 夕方の公園では\n★\n静かに眠っている。\n(A) 池の\n(B) 白い\n(C) 鳥が\n(D) そばで",
]


class Model(RecordingOllamaClient):
    """Says that the first choice is right, whatever it is asked."""

    def __init__(self) -> None:
        super().__init__(models=["qwen3.5:4b"])

    def chat(self, **kwargs) -> dict:
        super().chat(**kwargs)
        prompt = kwargs["messages"][-1]["content"]
        reply: dict[str, object] = {"answer": "1", "rationale": "因為在池邊。", "confidence": 0.9}
        if "[[chunk_id:" in prompt:
            item = {
                **reply,
                "citation_page": 2,
                "question": "夕方の公園では ＿＿ ＿＿ ★ ＿＿ 静かに眠っている。",
                "choices": ["池の", "白い", "鳥が", "そばで"],
                "answer": "池の",
                "source_excerpt": "夕方の公園では",
                "source_question_number": "37",
            }
            reply = {"items": [] if "supplemental pass" in prompt else [item]}
        return {"message": {"content": json.dumps(reply)}}


class Learner:
    def __init__(self, client: TestClient, model: Model) -> None:
        self.client, self.model = client, model
        self.project = f"/projects/{self._ask('post', '/projects', json={'name': 'Birds'})['id']}"
        files = {"file": ("birds.pdf", minimal_pdf("Synthetic."), "application/pdf")}
        source = self._ask("post", f"{self.project}/sources", files=files)["id"]
        self.generations = f"{self.project}/sources/{source}/question-generations"

    def _ask(self, method: str, path: str, **body) -> dict:
        response = getattr(self.client, method)(path, headers=HEADERS, **body)
        assert response.status_code < 300, response.text
        return response.json()

    def generate(self) -> dict:
        body = {"limit": 50, "strategy": "hybrid_reasoning"}
        return self._ask("post", self.generations, json=body)

    def questions(self) -> dict[str, dict]:
        items = self._ask("get", f"{self.project}/questions")["items"]
        return {item["source_question_number"]: item for item in items}

    def edit(self, number: str, **fields) -> dict:
        path = f"{self.project}/questions/{self.questions()[number]['id']}"
        return self._ask("patch", path, json=fields)

    def practise(self) -> dict:
        return self._ask("post", f"{self.project}/practice-sessions", json={})

    def answer(self, session: dict, question_id: str, answer: str) -> dict:
        path = f"{self.project}/practice-sessions/{session['id']}/attempts"
        body = {"question_id": question_id, "selected_answer": answer}
        return self._ask("post", path, json=body)


@pytest.fixture
def learner(tmp_path, monkeypatch):
    monkeypatch.setattr(conftest, "_fake_source_pages", lambda *_args: PAGES)
    model = Model()
    app = create_app(
        settings=Settings(
            data_dir=tmp_path,
            api_token=AUTH_TOKEN,
            reading_solver_enabled=False,
            question_jobs_on_upload=False,
        ),
        llm_provider=OllamaProvider("http://127.0.0.1:11434", "qwen3.5:4b", 1, client=model),
        capture_runtime_client=TestCaptureRuntimeClient(),
        source_processing_async_jobs=False,
        background_question_jobs=False,
    )
    with TestClient(app) as client:
        yield Learner(client, model)


def test_it_is_stored_without_an_answer_and_says_that_its_blanks_were_not_read(learner) -> None:
    request = learner.generate()

    assert (request["status"], request["generated_count"]) == ("succeeded", 3)
    assert request["unavailable_blocks"] == []
    questions = learner.questions()
    assert {number: question["blanks_not_read"] for number, question in questions.items()} == {
        "35": False, "36": True, "37": True
    }
    assert questions["35"]["answer"] == "1 池の"
    for number, page in (("36", 1), ("37", 2)):
        question = questions[number]
        assert question["item_kind"] == "word_order"
        assert "＿" not in question["question"]
        assert (question["answer"], question["answer_key_source"]) == (None, "manual")
        assert (question["rationale"], question["rationale_origin"]) == (None, None)
        assert question["citation_page"] == page


def test_a_further_request_does_not_bring_it_again(learner) -> None:
    learner.generate()
    asked = len(learner.model.chat_calls)

    request = learner.generate()

    assert (request["status"], request["generated_count"]) == ("succeeded", 0)
    assert (request["pages_done"], request["pages_total"]) == (0, 0)
    assert len(learner.model.chat_calls) == asked
    assert len(learner.questions()) == 3


def test_it_is_practised_once_the_learner_has_put_in_the_answer(learner) -> None:
    learner.generate()
    first = learner.practise()
    assert [question["source_id"] is not None for question in first["questions"]] == [True]
    learner._ask("post", f"{learner.project}/practice-sessions/{first['id']}/abandon")

    edited = learner.edit("36", answer="2 白い")

    assert (edited["answer_key_source"], edited["blanks_not_read"]) == ("manual", True)
    session = learner.practise()
    assert edited["id"] in session["question_ids"]
    assert learner.answer(session, edited["id"], "2 白い")["is_correct"] is True


def test_with_its_blanks_put_in_it_still_waits_for_the_answer(learner) -> None:
    learner.generate()

    edited = learner.edit("36", question="朝の公園では ＿＿ ＿＿ ★ ＿＿ 楽しそうに歌っている。")

    # The page of the questions keeps a question of this kind as long as it has no answer.
    assert (edited["item_kind"], edited["answer"]) == ("word_order", None)
    assert edited["blanks_not_read"] is False
    assert edited["id"] not in learner.practise()["question_ids"]
