"""Questions about one passage follow each other in a practice."""

from __future__ import annotations

from cert_prep_backend.practice.domain import PracticeQuestion, passages_together


def _question(
    question_id: str, passage: str | None = None, source_id: str | None = "book"
) -> PracticeQuestion:
    return PracticeQuestion(
        id=question_id,
        question=f"{question_id}?",
        choices=("A", "B"),
        correct_answer="A",
        citation_page=3,
        source_id=source_id,
        passage=passage,
    )


def _asked(drawn: list[PracticeQuestion], source_order: list[str]) -> list[str]:
    return [question.id for question in passages_together(drawn, source_order)]


def test_they_stand_where_the_first_of_them_was_drawn_in_the_order_of_the_source() -> None:
    drawn = [
        _question("grammar-1"),
        _question("cats-3", "Cats sleep."),
        _question("dogs-1", "Dogs bark."),
        _question("cats-1", "Cats sleep."),
        _question("grammar-2"),
        _question("cats-2", "Cats sleep."),
    ]

    assert _asked(drawn, ["cats-1", "cats-2", "cats-3", "dogs-1", "grammar-1"]) == [
        "grammar-1",
        "cats-1",
        "cats-2",
        "cats-3",
        "dogs-1",
        "grammar-2",
    ]


def test_the_same_words_in_two_sources_are_two_passages() -> None:
    drawn = [
        _question("a-1", "Cats sleep."),
        _question("b-1", "Cats sleep.", "other book"),
        _question("a-2", "Cats sleep."),
    ]

    assert _asked(drawn, ["a-1", "a-2"]) == ["a-1", "a-2", "b-1"]


def test_a_question_that_left_its_source_comes_after_the_others_of_its_passage() -> None:
    drawn = [
        _question("gone", "Cats sleep."),
        _question("cats-2", "Cats sleep."),
        _question("cats-1", "Cats sleep."),
    ]

    assert _asked(drawn, ["cats-1", "cats-2"]) == ["cats-1", "cats-2", "gone"]
