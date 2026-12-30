"""An exam page that a model answered in full is not sent to it again. All text is invented."""

from __future__ import annotations

from dataclasses import replace

import pytest

from cert_prep_backend.authoring.domain.exam_chunks import chunks_with_exam_content
from cert_prep_backend.authoring.domain.models import (
    FoundQuestions,
    QuestionGenerationResult,
    QuestionGenerationStrategy,
    QuestionSuggestion,
    SourceChunk,
)
from cert_prep_backend.authoring.infrastructure.question_writing import ProviderQuestionWriting
from cert_prep_backend.platform.errors import LanguageModelUnavailable


def _page(number: int, text: str = "Choose a lamp from the damaged layout.") -> SourceChunk:
    text = f"{text} Page {number}."
    return SourceChunk(id=f"page-{number}", page_number=number, source_id="source", text=text)


def _notes(number: int) -> SourceChunk:
    return _page(number, "The old mill stands by the river.")


def _question(page: SourceChunk, name: str) -> QuestionSuggestion:
    return QuestionSuggestion(
        chunk_id=page.id,
        question=f"Where is the {name}?",
        choices=["here", f"at the {name}"],
        answer="here",
        answer_key_source="ai_inferred",
        rationale="",
        citation_page=page.page_number,
        source_excerpt=page.text,
    )


class Model:
    """Answers every page in full with one question, unless told otherwise."""

    provider = "ollama"
    model = "reader:9b"

    def __init__(self, *, names=("lamp",), refused=(), is_complete=True, failing=()) -> None:
        self.names = names
        self.refused = refused
        self.is_complete = is_complete
        self.failing = failing
        self.asked: list[list[str]] = []

    def write_reasoning_questions(self, chunks, limit):
        self.asked.append([chunk.id for chunk in chunks])
        if chunks[0].id in self.failing:
            raise LanguageModelUnavailable("Ollama returned invalid JSON.")
        return FoundQuestions(
            [_question(chunks[0], name) for name in self.names],
            self.is_complete,
            refused=[_question(chunks[0], name) for name in self.refused],
        )


def _request(model: Model, chunks, *, limit=50, stored=(), searched=()) -> QuestionGenerationResult:
    return ProviderQuestionWriting(searched_pages=searched).generate(
        model, chunks, limit, QuestionGenerationStrategy.HYBRID_REASONING, stored=stored
    )


def test_a_page_that_was_answered_in_full_is_not_asked_for_again() -> None:
    pages = [_page(1), _page(2)]
    first = _request(Model(), pages)
    assert [page.chunk_id for page in first.searched_pages] == ["page-1", "page-2"]

    again = Model()
    second = _request(again, pages, stored=first.suggestions, searched=first.searched_pages)
    assert again.asked == []
    assert (second.suggestions, second.searched_pages) == ([], [])


def test_a_page_without_a_question_is_searched_too() -> None:
    assert len(_request(Model(names=()), [_page(1)]).searched_pages) == 1


def test_an_answer_that_may_not_be_all_leaves_the_page_open() -> None:
    assert _request(Model(is_complete=False), [_page(1)]).searched_pages == []


def test_a_page_whose_questions_the_limit_cut_off_stays_open() -> None:
    model = Model(names=("lamp", "door", "shelf"))
    first = _request(model, [_page(1), _page(2)], limit=2)
    assert (len(first.suggestions), first.searched_pages) == (2, [])
    # The next request brings the third question, and then the page is done.
    second = _request(model, [_page(1)], limit=2, stored=first.suggestions)
    assert [item.question for item in second.suggestions] == ["Where is the shelf?"]
    assert [page.chunk_id for page in second.searched_pages] == ["page-1"]


def test_a_page_with_a_question_that_was_refused_stays_open() -> None:
    model = Model(names=("lamp",), refused=("door",))
    first = _request(model, [_page(1)])
    assert first.searched_pages == []
    # Refused again when it is stored already, it is no question that is missing.
    second = _request(model, [_page(1)], stored=[*first.suggestions, _question(_page(1), "door")])
    assert len(second.searched_pages) == 1
    # Nor is one that the same answer has in a form that was admitted.
    assert len(_request(Model(refused=("lamp",)), [_page(1)]).searched_pages) == 1


def test_only_a_failed_page_stays_open() -> None:
    result = _request(Model(failing=["page-2"]), [_page(1), _page(2), _page(3)])
    assert [page.chunk_id for page in result.searched_pages] == ["page-1", "page-3"]


def test_notes_and_recordings_are_asked_for_every_time() -> None:
    chunks = [_notes(1), _notes(2), replace(_notes(3), id="segment", page_number=None)]
    assert _request(Model(), chunks).searched_pages == []
    # Also when a page beside them once made them look like pages of an exam.
    beside = [replace(chunk, is_beside_an_exam_page=True) for chunk in chunks[:2]]
    searched = _request(Model(), beside).searched_pages
    assert len(searched) == 2
    again = Model()
    _request(again, chunks, searched=searched)
    assert again.asked == [["page-1", "page-2"], ["segment"]]


def test_notes_around_a_searched_page_are_not_put_together() -> None:
    pages = chunks_with_exam_content([_notes(1), _notes(2), _page(3), _notes(4), _notes(5)])
    searched = _request(Model(), pages).searched_pages
    assert [page.chunk_id for page in searched] == ["page-2", "page-3", "page-4"]
    again = Model()
    _request(again, pages, searched=searched)
    assert again.asked == [["page-1"], ["page-5"]]


@pytest.mark.parametrize("change", ["text", "model", "way of asking"])
def test_a_changed_text_model_or_way_of_asking_opens_the_page(change, monkeypatch) -> None:
    pages = [_page(1), _page(2)]
    searched = _request(Model(), pages).searched_pages
    again = Model()
    expected = [["page-1"], ["page-2"]]
    if change == "text":
        pages[0] = replace(pages[0], text=f"{pages[0].text} A corrected word.")
        expected = [["page-1"]]
    elif change == "model":
        again.model = "reader:27b"
    else:
        monkeypatch.setattr(
            "cert_prep_backend.authoring.infrastructure.question_writing.EXAM_PAGE_SEARCH_VERSION",
            10_000,
        )
    _request(again, pages, searched=searched)
    assert again.asked == expected
