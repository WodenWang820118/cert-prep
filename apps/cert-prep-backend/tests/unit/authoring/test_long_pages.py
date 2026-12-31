"""All text of a page reaches the model, in parts when it is too long for one prompt, and every
question comes once and whole. All text is invented."""

from __future__ import annotations

from dataclasses import replace
import json
import re

import pytest

from cert_prep_backend.authoring.domain.models import (
    QuestionGenerationResult,
    QuestionGenerationStrategy,
    SourceChunk,
)
from cert_prep_backend.authoring.domain.page_parts import page_parts
from cert_prep_backend.authoring.infrastructure.question_writing import ProviderQuestionWriting

# In characters of English.
_LONGEST_PART = 4_000

_QUESTION = """{n}. Shelf {n} of the lamp store at the old mill holds one lamp only. The keeper
writes its colour into the book every evening, and nobody else may move the lamp
before the book is signed. Which lamp does the keeper find on shelf {n}?
A. The red lamp {n}
B. The green lamp {n}
C. The blue lamp {n}
D. The grey lamp {n}
"""


def _page(questions: int, number: int = 1) -> SourceChunk:
    text = "Choose the best answer.\n" + "".join(
        _QUESTION.format(n=n) for n in range(1, questions + 1)
    )
    return SourceChunk(id=f"page-{number}", page_number=number, text=text, source_id="source")


class Reader:
    """A model that gives what the prompt shows of every question, also of one that is cut."""

    provider = "ollama"
    model = "reader:9b"

    def __init__(self, *, failing: str = "") -> None:
        self.failing = failing
        self.texts: list[str] = []

    def json_chat_session(self, operation):
        return operation(self._chat)

    def _chat(self, messages, **_options) -> str:
        prompt = messages[-1]["content"]
        ((page, text),) = re.findall(r"\[\[chunk_id:\S+ page:(\d+)\]\]\n(.*)\n解說", prompt, re.DOTALL)
        if "supplemental pass" in prompt:
            return json.dumps({"items": []})
        self.texts.append(text)
        if self.failing and self.failing in text:
            return "not an object"
        return json.dumps({"items": [{**item, "citation_page": page} for item in self._items(text)]})

    @staticmethod
    def _items(text: str):
        for block in re.split(r"\n(?=\d+\. Shelf)", text):
            stem, *choices = re.split(r"\n(?=[A-D]\. )", block)
            stem = " ".join(re.sub(r"^\d+\. ", "", stem).split())
            if len(choices) >= 2:
                yield {
                    "question": stem, "choices": [choice.strip() for choice in choices],
                    "answer": "A", "source_excerpt": stem, "confidence": 1,
                }


def _ask(model: Reader, *pages: SourceChunk, limit=50, stored=(), progress=None) -> QuestionGenerationResult:
    writing = ProviderQuestionWriting(
        report_progress=None if progress is None else lambda *pages: progress.append(pages)
    )
    strategy = QuestionGenerationStrategy.HYBRID_REASONING
    return writing.generate(model, pages, limit, strategy, stored=stored)


def _numbers(result: QuestionGenerationResult) -> list[int]:
    return [int(re.findall(r"shelf (\d+)\?", item.question)[0]) for item in result.suggestions]


def test_a_page_is_shown_as_a_whole_as_long_as_a_reply_can_hold_its_questions() -> None:
    model, page = Reader(), _page(11)
    assert 3_000 < len(page.text) <= _LONGEST_PART
    result = _ask(model, page)
    assert model.texts == [page.text.strip()]
    assert _numbers(result) == list(range(1, 12))
    assert [found.chunk_id for found in result.searched_pages] == ["page-1"]


@pytest.mark.parametrize("questions", (17, 20, 23, 34))
def test_a_longer_page_brings_every_question_once_and_whole(questions) -> None:
    model, page, progress = Reader(), _page(questions), []
    result = _ask(model, page, progress=progress)
    assert len(model.texts) > 1
    assert all(len(text) <= _LONGEST_PART for text in model.texts)
    assert _numbers(result) == list(range(1, questions + 1))
    for number, found in enumerate(result.suggestions, start=1):
        printed = _QUESTION.format(n=number)
        assert f"{number}. {found.question}" in " ".join(printed.split())
        assert list(found.choices) == printed.splitlines()[3:]
        assert (found.chunk_id, found.citation_page) == ("page-1", 1)
    orders = [found.source_order for found in result.suggestions]
    assert orders == sorted(set(orders))
    # The page counts once, and is done with its last part.
    assert progress == [(0, 1), (1, 1)]
    assert [found.chunk_id for found in result.searched_pages] == ["page-1"]


def test_a_page_with_a_part_that_got_no_answer_stays_open() -> None:
    page, progress = _page(20), []
    result = _ask(Reader(failing="lamp 20"), page, _page(1, number=2), progress=progress)
    # The other part is answered, and what it brought is kept.
    assert 1 in _numbers(result) and 20 not in _numbers(result)
    assert progress[-1] == (1, 2)
    assert [found.chunk_id for found in result.searched_pages] == ["page-2"]


def test_a_page_whose_last_part_was_not_asked_for_stays_open() -> None:
    model = Reader()
    first = _ask(model, _page(20), limit=3)
    assert (len(model.texts), _numbers(first), first.searched_pages) == (1, [1, 2, 3], [])
    second = _ask(model, _page(20), stored=first.suggestions)
    assert _numbers(second) == list(range(4, 21))
    assert [found.chunk_id for found in second.searched_pages] == ["page-1"]


@pytest.mark.parametrize(("character", "length"), [("水", 2_400), ("a", 4_000)])
def test_the_parts_of_a_page_without_lines_hold_all_of_it(character, length) -> None:
    text = character * 10_000 + "."
    parts = page_parts(SourceChunk(id="page-1", page_number=1, text=text))
    assert {len(part.text_in_prompt()) for part in parts[:-1]} == {length}
    assert parts[-1].text_in_prompt().endswith(".")
    pieces = [part.part for part in parts if part.part is not None]
    for one, following in zip(pieces, pieces[1:]):
        assert following.start < one.questions_to == following.questions_from < one.end


class Forgetful(Reader):
    """Does not see one question in the first part of its page."""

    def __init__(self, number: str) -> None:
        super().__init__()
        self.number = number

    def _items(self, text: str):
        return [
            item
            for item in super()._items(text)
            if not text.startswith("Choose") or f"shelf {self.number}?" not in item["question"]
        ]


def test_a_question_that_a_part_opens_in_the_middle_of_is_left_out() -> None:
    page = _page(20)
    # The first line grows until the second part does not open with the number of a question.
    while (second := page_parts(page)[1].text_in_prompt())[0].isdigit() or second[1] == ".":
        page = replace(page, text=page.text.replace("answer.", "answer. Look twice.", 1))
    number = re.findall(r"on shelf (\d+)\?", second)[0]
    assert f"\n{number}. Shelf" not in second
    result = _ask(Forgetful(number), page)
    assert _numbers(result) == [n for n in range(1, 21) if n != int(number)]
    # Asked again, the model can bring it.
    assert result.searched_pages == []


class SameWords(Reader):
    """Its page asks every question with the same words; only their choices differ."""

    @staticmethod
    def _items(text: str):
        for item in Reader._items(text):
            number = ord(item["choices"][0][-1]) - ord("a") + 1
            yield {
                **item, "question": item["question"].split(". ")[-1],
                "source_question_number": str(number),
            }


def test_a_question_that_the_page_asks_again_is_taken_with_its_own_choices() -> None:
    page = _page(20)
    text = re.sub(r"on shelf \d+\?", "on that shelf?", page.text)
    text = re.sub(r"lamp (\d+)$", lambda found: f"lamp {chr(96 + int(found[1]))}", text, flags=re.MULTILINE)
    result = _ask(SameWords(), replace(page, text=text))
    assert [question.choices[0][-1] for question in result.suggestions] == list("abcdefghijklmnopqrst")
    assert {question.question for question in result.suggestions} == {
        "Which lamp does the keeper find on that shelf?"
    }
    assert [found.chunk_id for found in result.searched_pages] == ["page-1"]
