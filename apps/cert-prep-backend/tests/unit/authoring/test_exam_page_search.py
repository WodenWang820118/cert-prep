"""When a model has answered an exam page in full, and how long that holds. All text is invented."""

from __future__ import annotations

import ast
from dataclasses import replace
import hashlib
import inspect
import json

import pytest

from cert_prep_backend.authoring.domain import (
    copied_choices,
    deterministic_parser,
    order_questions,
    page_parts,
    question_admission,
    question_passages,
    question_text,
    stem_blanks,
)
from cert_prep_backend.authoring.domain.exam_chunks import chunks_with_exam_content
from cert_prep_backend.authoring.domain.models import SourceChunk
from cert_prep_backend.authoring.infrastructure import ollama_question_writer, reasoning_parser
from cert_prep_backend.authoring.infrastructure.ollama_question_writer import (
    EXAM_PAGE_SEARCH_VERSION,
    OllamaQuestionWriter,
)
from cert_prep_backend.platform.errors import LanguageModelUnavailable

# The way of asking that each version stands for.
_WAY_OF_ASKING = {
    1: "4ecadaafafe9607c", 2: "d0e63bcda836e1d0", 3: "cdd2f772239465f5", 4: "dc3d1f8c526c24ca",
    5: "37a06cc467508a8f",
}


def _code(module: object) -> str:
    """The module without its comments and docstrings."""

    tree = ast.parse(inspect.getsource(module))
    for node in ast.walk(tree):
        body = getattr(node, "body", None)
        if isinstance(body, list) and body and isinstance(body[0], ast.Expr):
            if isinstance(body[0].value, ast.Constant):
                body[0].value.value = ""
    return ast.unparse(tree)


def test_a_changed_way_of_asking_has_a_new_version() -> None:
    """When this fails, the code of the prompts, of the reading of a reply or of the admission
    rules changed. If another question can come of that, raise EXAM_PAGE_SEARCH_VERSION, so that
    the pages searched before are asked for again. Then enter the digest that the message shows."""

    modules = (
        ollama_question_writer, reasoning_parser, deterministic_parser, question_admission,
        question_passages, question_text, page_parts, stem_blanks, copied_choices, order_questions,
    )
    code = "\n".join(map(_code, modules)).replace(
        f"EXAM_PAGE_SEARCH_VERSION = {EXAM_PAGE_SEARCH_VERSION}", ""
    )
    assert _WAY_OF_ASKING.get(EXAM_PAGE_SEARCH_VERSION) == (
        hashlib.sha256(code.encode()).hexdigest()[:16]
    )


PAGE = SourceChunk(
    id="page-1",
    page_number=1,
    text="Choose one. "
    + " ".join(f"Which lamp is on shelf {n}? red{n} | blue{n}" for n in range(1, 6))
    + " Copyright Lamp House.",
)


def _item(number: int, **changes: object) -> dict[str, object]:
    return {
        "chunk_id": "chunk-1",
        "question": f"Which lamp is on shelf {number}?",
        "choices": [f"red{number}", f"blue{number}"],
        "answer": f"red{number}",
        "source_excerpt": f"Which lamp is on shelf {number}?",
        "confidence": 0.9,
        **changes,
    }


REFUSED = _item(5, choices=["never printed", "nor this"], answer="nor this")


class Replies:
    """A model that gives these replies, one after the other."""

    def __init__(self, replies: list[object]) -> None:
        self.left = [json.dumps(reply) for reply in replies]
        self.asked: list[object] = []

    def json_chat_session(self, operation):
        return operation(self._chat)

    def _chat(self, messages, **_options) -> str:
        self.asked.append(messages)
        return self.left.pop(0)


def test_the_same_pages_are_asked_for_in_the_same_words_after_another_import() -> None:
    """A model answers another prompt with other questions, so no id of the database is in it."""

    asked = []
    for ids in (["4a7e", "91c0"], ["d2b8", "07f3"]):
        chunks = [replace(PAGE, id=ids[0]), replace(PAGE, id=ids[1], page_number=2)]
        model = Replies([{"items": [_item(1), _item(2, chunk_id="chunk-2")]}, {"items": [_item(3)]}])
        found = OllamaQuestionWriter(model).write_reasoning_questions(chunks, 50)
        assert [item.chunk_id for item in found.suggestions] == [ids[0], ids[1], ids[0]]
        asked.append(model.asked)
        assert not any(id_ in json.dumps(model.asked) for id_ in ids)
    assert asked[0] == asked[1]


@pytest.mark.parametrize(
    ("named", "is_admitted"),
    [
        ({"chunk_id": None, "citation_page": 1}, True),
        ({"chunk_id": None, "citation_page": 2}, False),
        ({"chunk_id": None}, False),
        ({"chunk_id": "chunk-2"}, False),
        ({"chunk_id": "page-1"}, False),
    ],
)
def test_an_item_that_names_no_known_chunk_needs_its_page(named, is_admitted) -> None:
    model = Replies([{"items": [_item(1, **named)]}])
    found = OllamaQuestionWriter(model).write_reasoning_questions([PAGE], 1)
    assert [item.chunk_id for item in found.suggestions] == ["page-1"] * is_admitted


@pytest.mark.parametrize(("too_long_by", "is_complete"), [(0, True), (1, False)])
def test_a_page_that_the_prompt_cuts_is_not_answered_in_full(too_long_by, is_complete) -> None:
    page = replace(PAGE, text=PAGE.text.ljust(4_000 + too_long_by, "."))
    for replies in ([[]], [[_item(1)], []]):
        model = Replies([{"items": items} for items in replies])
        result = OllamaQuestionWriter(model).write_reasoning_questions([page], len(replies) * 2 - 1)
        assert (len(result.suggestions), result.is_complete) == (len(replies) - 1, is_complete)


@pytest.mark.parametrize(
    ("changes", "is_refused_question"),
    [
        # A question of the page, written wrongly.
        ({"source_excerpt": "Which lamp (A) red3 (B) blue3?"}, True),
        ({"question": "Quelle lampe se trouve ici?"}, True),
        ({"confidence": "sure"}, True),
        ({"answer": "green"}, True),
        ({"chunk_id": "page-7"}, True),
        # Made up: the choices are not on the page either.
        ({"question": "What does the writer feel?", "choices": ["regret", "pride"], "answer": "pride"}, False),
        ({"question": "次の文章を読んで、最もよいものを選びなさい。"}, False),
        ({"choices": []}, False),
        # Never a question, however often the page is asked for.
        ({"source_excerpt": "Copyright Lamp House."}, False),
    ],
)
def test_a_refused_item_is_a_question_when_the_page_prints_its_choices(
    changes, is_refused_question
) -> None:
    model = Replies([{"items": [_item(3, **changes)]}, {"items": []}])
    result = OllamaQuestionWriter(model).write_reasoning_questions([PAGE], 5)
    assert (result.suggestions, result.is_complete) == ([], True)
    refused = [(question.chunk_id, list(question.choices)) for question in result.refused]
    assert refused == ([("page-1", ["red3", "blue3"])] if is_refused_question else [])


def test_an_item_that_was_read_already_is_not_refused() -> None:
    text = "Mondai 1 Choose the correct word.\n1 Which lamp is on?\n1 red\n2 green\n3 blue\n4 grey"
    page = SourceChunk(id="page-1", page_number=1, text=text, source_id="source")
    (page,) = chunks_with_exam_content([page])
    item = _item(1, question="Which lamp is on?", choices=["red", "green", "blue", "grey"], answer="red",
                 source_excerpt="Which lamp is on?", source_question_number="1")
    model = Replies([{"items": [item]}, {"items": []}])
    result = OllamaQuestionWriter(model).write_reasoning_questions([page], 5)
    assert (result.suggestions, list(result.refused)) == ([], [])


def test_a_reply_that_was_cut_off_is_no_answer() -> None:
    """A reply that ends at the length limit of the model could look like one with fewer questions."""

    reply = json.dumps({"items": [_item(1), _item(2)]})
    for end in range(len(reply)):
        with pytest.raises(LanguageModelUnavailable):
            reasoning_parser.json_payload(reply[:end])


@pytest.mark.parametrize(
    ("limit", "replies", "found", "is_complete"),
    [
        # Fewer than asked for, the last time it was asked.
        (5, [[_item(1), _item(2)], []], 2, True),
        (5, [[_item(1), _item(2)], [_item(3)]], 3, True),
        (5, [[], []], 0, True),
        (1, [[]], 0, True),
        # As many as asked for: there may be more, also when some were refused.
        (2, [[_item(1), _item(2)]], 2, False),
        (3, [[_item(1), _item(2), REFUSED], [REFUSED]], 2, False),
        (1, [[REFUSED]], 0, False),
        # No list of questions is no answer.
        (1, [None], 0, False),
    ],
)
def test_an_answer_is_complete_with_fewer_questions_than_were_asked_for(
    limit, replies, found, is_complete
) -> None:
    model = Replies([{} if items is None else {"items": items} for items in replies])
    result = OllamaQuestionWriter(model).write_reasoning_questions([PAGE], limit)
    assert (len(result.suggestions), result.is_complete) == (found, is_complete)
    assert model.left == []
