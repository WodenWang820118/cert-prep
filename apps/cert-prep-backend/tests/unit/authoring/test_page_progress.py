"""How many pages of a request are done, of those it works on. All text is invented."""

from __future__ import annotations

from dataclasses import replace

from cert_prep_backend.authoring.domain.models import (
    FoundQuestions,
    QuestionGenerationStrategy,
    SourceChunk,
)
from cert_prep_backend.authoring.infrastructure.question_writing import ProviderQuestionWriting
from cert_prep_backend.platform.errors import LanguageModelUnavailable


def _read(number: int, questions: int = 1) -> SourceChunk:
    text = "Mondai 1 Choose the correct word.\n" + "\n".join(
        f"{number * 10 + index} Which lamp is number {number}{index}?\n1 red\n2 green\n3 blue\n4 grey"
        for index in range(questions)
    )
    return SourceChunk(id=f"page-{number}", page_number=number, text=text, source_excerpt=text)


def _unread(number: int) -> SourceChunk:
    text = f"Choose a lamp from the damaged layout. Page {number}."
    return SourceChunk(id=f"page-{number}", page_number=number, text=text)


def _notes(number: int) -> SourceChunk:
    return replace(_unread(number), text=f"The old mill stands by the river. Page {number}.")


class Model:
    provider = "ollama"
    model = "reader:9b"

    def __init__(self, *, answers=True, failing=()) -> None:
        self.answers = answers
        self.failing = failing
        self.events: list[object] = []

    def write_fast_first_question(self, chunk, candidate):
        self.events.append("answer")
        return replace(candidate, answer=candidate.choices[0]) if self.answers else None

    def write_reasoning_questions(self, chunks, limit):
        self.events.append("search")
        if chunks[0].id in self.failing:
            raise LanguageModelUnavailable("Ollama returned invalid JSON.")
        return FoundQuestions([], True)


def _progress(model: Model, chunks, limit=50, **writing) -> list[tuple[int, int]]:
    seen: list[tuple[int, int]] = []

    def report(done: int, total: int) -> None:
        seen.append((done, total))
        model.events.append((done, total))

    ProviderQuestionWriting(report_progress=report, **writing).generate(
        model, chunks, limit, QuestionGenerationStrategy.HYBRID_REASONING
    )
    return seen


def test_answers_and_searches_count_by_their_page() -> None:
    model = Model()
    _progress(model, [_read(1, questions=2), _unread(2), _read(3)])
    # The numbers are known before the first call; a page is done with its last question.
    assert model.events == [
        (0, 3), "answer", "answer", (1, 3), "answer", (2, 3), "search", (3, 3)
    ]


def test_pages_that_are_asked_for_together_are_done_together() -> None:
    assert _progress(Model(), [_notes(1), _notes(2), _unread(4)]) == [(0, 3), (2, 3), (3, 3)]


def test_a_page_that_was_not_answered_is_not_done() -> None:
    model = Model(failing=["page-1"])
    assert _progress(model, [_unread(1), _unread(2)]) == [(0, 2), (1, 2)]


def test_only_pages_that_the_request_works_on_count() -> None:
    # Two questions fill the request, so neither the second page nor the third is planned.
    pages = [_read(1, questions=2), _read(2), _unread(3)]
    assert _progress(Model(), pages, limit=2) == [(0, 1), (1, 1)]
    assert _progress(Model(), [replace(_unread(1), text=" ")]) == []


def test_a_request_with_nothing_to_do_has_no_pages() -> None:
    searched = ProviderQuestionWriting().generate(
        Model(), [_unread(3)], 50, QuestionGenerationStrategy.HYBRID_REASONING
    ).searched_pages
    assert _progress(Model(), [_unread(3)], searched_pages=searched) == []


def test_a_question_without_an_answer_brings_further_pages_into_the_plan() -> None:
    pages = [_read(1), _unread(2), _unread(3)]
    assert _progress(Model(answers=False), pages, limit=1) == [
        (0, 1), (1, 1), (1, 3), (2, 3), (3, 3)
    ]


def test_a_recording_has_no_pages_to_count() -> None:
    segments = [replace(_notes(number), page_number=None) for number in (1, 2)]
    assert _progress(Model(), segments) == []
