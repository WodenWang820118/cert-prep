"""Which generated questions a source has already. All text is invented."""

from __future__ import annotations

from dataclasses import replace

import pytest

from cert_prep_backend.authoring.domain.known_questions import KnownQuestions
from cert_prep_backend.authoring.domain.models import QuestionSuggestion

STEM = "The lamp stands on the ( ) shelf of the red cupboard."
CHOICES = ("upper", "lower", "empty", "narrow")


def _question(stem: str = STEM, **changes) -> QuestionSuggestion:
    question = QuestionSuggestion(
        chunk_id="page-1",
        question=stem,
        choices=CHOICES,
        answer="upper",
        answer_key_source="ai_inferred",
        rationale="",
        citation_page=1,
        source_excerpt=f"3. {STEM}",
    )
    return replace(question, **changes)


def _read(number: int, stem: str = STEM, choices=CHOICES) -> QuestionSuggestion:
    return _question(
        stem,
        choices=[f"{label} {choice}" for label, choice in enumerate(choices, 1)],
        source_question_number=str(number),
        source_excerpt=f"{number} {stem}\n1 {choices[0]}\n2 {choices[1]}",
    )


@pytest.mark.parametrize(
    "again",
    [
        _question(),
        _question(STEM.upper() + " "),
        # A model writes the blank and the labels in another way each time.
        _question(STEM.replace("( )", "_"), choices=[f"({x}) {c}" for x, c in zip("ABCD", CHOICES)]),
        _question(STEM.replace("( )", ""), choices=[f"{x}. {c}" for x, c in zip("ABCD", CHOICES)]),
        # It leaves out a part of the stem, or adds the number.
        _question(STEM[:35], source_question_number="3"),
    ],
)
def test_the_same_question_in_other_words_is_known(again) -> None:
    assert KnownQuestions([_question()]).take_new([again]) == []
    assert KnownQuestions([again]).take_new([_question()]) == []


@pytest.mark.parametrize(
    "edited",
    [
        {"question": "Where is the lamp?"},
        {"choices": ["high", "low", "bare", "slim"]},
        {"source_question_number": "13"},
        {"question": "Where is the lamp?", "source_question_number": "13"},
        {"question": "Where is the lamp?", "choices": ["high", "low", "bare", "slim"]},
        {"answer": None, "source_excerpt": None, "source_order": 0},
    ],
)
def test_a_question_that_the_learner_edited_is_known(edited) -> None:
    read = _read(3)
    assert KnownQuestions([replace(read, **edited)]).take_new([read]) == []


def test_a_question_of_a_model_that_the_learner_edited_is_known() -> None:
    for edited in ({"question": "Where is the lamp?"}, {"choices": ["high", "low", "bare", "slim"]}):
        assert KnownQuestions([_question(**edited)]).take_new([_question()]) == []


def test_other_questions_are_new() -> None:
    known = KnownQuestions([_read(3)])
    others = [
        # Papers ask the same about several texts of a page.
        _read(4, choices=("one", "two", "three", "four")),
        _read(5, "The key hangs behind the blue door.", CHOICES),
        _question("The bell rings behind the gate.", source_excerpt="6. The bell rings"),
        _question(chunk_id="page-2"),
    ]
    assert known.take_new(others) == others
    # Two statements of one text have the same choices and can have the same excerpt.
    text = "The lamp is red. The key is blue."
    first, second = (
        _question(stem, choices=("true", "false"), source_excerpt=text)
        for stem in ("The lamp is red.", "The key is blue.")
    )
    assert KnownQuestions([first]).take_new([second]) == [second]


def test_a_question_that_a_model_puts_differently_for_the_same_excerpt_is_known() -> None:
    first, second = (
        _question(stem, source_excerpt="The porter borrowed a hammer and a drill.")
        for stem in ("How many lamps may a guest take?", "A guest may take how many lamps?")
    )
    assert KnownQuestions([first]).take_new([second]) == []


def test_the_same_stem_about_another_text_is_another_question() -> None:
    # A model need not give the number, and papers ask the same about several texts of a page.
    first, second = (
        _question("What does the writer think?", choices=choices, source_excerpt=excerpt)
        for choices, excerpt in (
            (CHOICES, "The first letter praises the lamp."),
            (("one", "two", "three", "four"), "The second letter is about the key."),
        )
    )
    for numbers in ((None, None), ("3", None), (None, "4")):
        asked = [
            replace(question, source_question_number=number)
            for question, number in zip((first, second), numbers)
        ]
        assert KnownQuestions().take_new(asked) == asked
    # Other choices for the same excerpt, or another excerpt with the same choices: the same one.
    for again in ({"choices": second.choices}, {"source_excerpt": second.source_excerpt}):
        assert KnownQuestions([first]).take_new([replace(first, **again)]) == []


def test_a_digit_inside_a_choice_is_no_label() -> None:
    choices = ("11月", "12月", "13日", "14日")
    known = KnownQuestions([_question("When?", choices=("1月", "2月", "3日", "4日"))])
    other = _question("Since when?", choices=choices, source_excerpt="Since when?")
    assert known.take_new([other]) == [other]


def test_a_question_without_a_stem_is_not_taken_for_one_with_the_same_choices() -> None:
    known = KnownQuestions([_question("The door is shut.", source_excerpt="The door is shut.")])
    for stem in ("", " ... "):
        assert not known.knows(_question(stem, source_excerpt="The lamp is on."))


def test_a_choice_of_a_label_alone_is_no_shared_text() -> None:
    known = KnownQuestions([_question("", choices=("A ", "B ", "1 "))])
    other = _question("Which one?", choices=("C ", "D ", "2 "), source_excerpt="Which one?")
    assert known.take_new([other]) == [other]


def test_questions_taken_are_known_from_then_on_and_no_more_than_the_limit_are() -> None:
    known = KnownQuestions()
    first, second, third = (_read(number, f"What is on shelf {number}?") for number in (1, 2, 3))
    assert known.take_new([first, first, second, third], limit=2) == [first, second]
    assert known.take_new([first, second, third]) == [third]
    assert known.count_in({"page-1", "page-2"}) == 3
    assert known.count_in({"page-2"}) == 0
