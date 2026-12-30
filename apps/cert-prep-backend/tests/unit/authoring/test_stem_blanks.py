"""A sentence whose blank a model filled with the choices gets its blank back. The texts are
invented; the blank is lost on the pages as text recognition loses it."""

from __future__ import annotations

import pytest

from cert_prep_backend.authoring.domain.models import QuestionSuggestion, SourceChunk
from cert_prep_backend.authoring.domain.question_admission import AdmissionRejection
from cert_prep_backend.authoring.infrastructure.reasoning_parser import admit_reasoning_item

PAGE = """Vocabulary: choose the best answer.
1. The kettle was empty, so he went to
the well before breakfast.
(A) visit
(B) paint
(C) forget
(D) borrow
2. The lantern went out because the oil was nearly
(A) gone
(B) blue
(C) loud
(D) round
3. Which bird sings first?
(A) The wren
(B) The owl
(C) The crow
(D) The gull
4. A horse is_; a snail is not.
(A) a fast one
(B) a slow one
(C) an old one
(D) a red one
"""
WELL = ["visit", "paint", "forget", "borrow"]
OIL = ["gone", "blue", "loud", "round"]
BIRD = ["The wren", "The owl", "The crow", "The gull"]
HORSE = ["a fast one", "a slow one", "an old one", "a red one"]


def _admitted(
    stem: str, choices: list[str], excerpt: str | None = None, page: str = PAGE
) -> QuestionSuggestion | AdmissionRejection:
    chunk = SourceChunk(id="page-1", page_number=1, text=page)
    item = {
        "chunk_id": "page-1",
        "question": stem,
        "choices": choices,
        "answer": choices[0],
        "confidence": 1,
        "source_excerpt": stem if excerpt is None else excerpt,
    }
    return admit_reasoning_item(item, {1: chunk}, {"page-1": chunk})


@pytest.mark.parametrize(
    ("stem", "choices", "question", "excerpt"),
    [
        (
            "The kettle was empty, so he went to (A) visit (B) paint (C) forget (D) borrow the well before breakfast.",
            WELL,
            "The kettle was empty, so he went to ____ the well before breakfast.",
            "The kettle was empty, so he went to\nthe well before breakfast",
        ),
        # The choices have their labels, too, and stand in the order in which they were read.
        (
            "1. The kettle was empty, so he went to (B) paint, (A) visit, (D) borrow, (C) forget the well before breakfast.",
            ["(B) paint", "(A) visit", "(D) borrow", "(C) forget"],
            "1. The kettle was empty, so he went to ____ the well before breakfast.",
            "1. The kettle was empty, so he went to\nthe well before breakfast",
        ),
        # The model wrote the blank as well.
        (
            "The kettle was empty, so he went to ____ (A) visit (B) paint (C) forget (D) borrow the well before breakfast.",
            WELL,
            "The kettle was empty, so he went to ____ the well before breakfast.",
            "The kettle was empty, so he went to\nthe well before breakfast",
        ),
        # A choice that opens with a word like a label.
        (
            "A horse is A. a fast one B. a slow one C. an old one D. a red one; a snail is not.",
            HORSE,
            "A horse is ____; a snail is not.",
            "A horse is_; a snail is not",
        ),
        # The full stop behind the choices shows that the sentence ends with its blank.
        (
            "The lantern went out because the oil was nearly (A) gone (B) blue (C) loud (D) round.",
            OIL,
            "The lantern went out because the oil was nearly ____.",
            "The lantern went out because the oil was nearly",
        ),
    ],
)
def test_choices_in_the_sentence_become_a_blank(stem, choices, question, excerpt) -> None:
    admitted = _admitted(stem, choices)
    assert isinstance(admitted, QuestionSuggestion)
    assert (admitted.question, admitted.source_excerpt) == (question, excerpt)
    assert list(admitted.choices) == choices


def test_an_excerpt_that_stands_on_the_page_is_kept() -> None:
    excerpt = "so he went to\nthe well before breakfast.\n(A) visit"
    stem = "The kettle was empty, so he went to (A) visit (B) paint (C) forget (D) borrow the well before breakfast."
    admitted = _admitted(stem, WELL, excerpt)
    assert isinstance(admitted, QuestionSuggestion)
    assert admitted.source_excerpt == excerpt


@pytest.mark.parametrize(
    ("stem", "choices", "question"),
    [
        # Behind a whole question they are a copy, not a blank.
        ("Which bird sings first? (A) The wren (B) The owl (C) The crow (D) The gull", BIRD, "Which bird sings first?"),
        ("Which bird sings first? (A) The wren (B) The owl (C) The crow (D) The gull.", BIRD, "Which bird sings first?"),
        # A quotation ends the sentence, too.
        (
            'She told him: "Which bird sings first?" (A) The wren (B) The owl (C) The crow (D) The gull.',
            BIRD,
            'She told him: "Which bird sings first?"',
        ),
        # The sentence may end with a blank or with its last word: it stays as the page has it.
        (
            "The lantern went out because the oil was nearly (A) gone (B) blue (C) loud (D) round",
            OIL,
            "The lantern went out because the oil was nearly",
        ),
    ],
)
def test_choices_behind_the_stem_are_cut_as_before(stem, choices, question) -> None:
    admitted = _admitted(stem, choices, "3. Which bird sings first?")
    assert isinstance(admitted, QuestionSuggestion)
    assert admitted.question == question


@pytest.mark.parametrize(
    "stem",
    [
        # Without labels the words could be the sentence.
        "The kettle was empty, so he went to visit paint forget borrow the well before breakfast.",
        # One label twice is no row of choices.
        "The kettle was empty, so he went to (A) visit (A) paint (C) forget (D) borrow the well before breakfast.",
        # Not all choices, or not in one place.
        "The kettle was empty, so he went to (A) visit (B) paint (C) forget the well before breakfast.",
        "The kettle was empty, so he went to (A) visit (B) paint the well (C) forget (D) borrow before breakfast.",
        # Other words around the blank than on the page, or in another order.
        "The kettle was empty, so he went to (A) visit (B) paint (C) forget (D) borrow the river before breakfast.",
        "Before breakfast the well (A) visit (B) paint (C) forget (D) borrow the kettle was empty, so he went to.",
        # Too short to know the place.
        "He went (A) visit (B) paint (C) forget (D) borrow to.",
    ],
)
def test_what_is_not_certain_is_refused(stem) -> None:
    assert _admitted(stem, WELL) in (
        AdmissionRejection.EXCERPT_NOT_IN_SOURCE, AdmissionRejection.STEM_NOT_IN_SOURCE
    )
    # An excerpt from the page does not make up for it: half of the sentence is no question.
    if "(A)" in stem:
        excerpt = "The kettle was empty, so he went to\nthe well before breakfast."
        assert _admitted(stem, WELL, excerpt) is AdmissionRejection.STEM_NOT_IN_SOURCE


@pytest.mark.parametrize(
    ("stem", "choices"),
    [
        ("His bare hands were cold after the walk.", ["is", "are"]),
        ("She painted the gold cat, fin, hall.", ["old", "at", "in", "all"]),
    ],
)
def test_the_first_letter_of_a_word_is_no_label(stem, choices) -> None:
    admitted = _admitted(stem, choices, page=f"5. {stem}\n{' '.join(choices)}")
    assert isinstance(admitted, QuestionSuggestion)
    assert admitted.question == stem


def test_a_stem_that_quotes_one_choice_is_not_changed() -> None:
    page = "5. Why does the letter say (B) paint is dear?\n(A) snow\n(B) paint\n(C) rain\n(D) wind"
    stem = "Why does the letter say (B) paint is dear?"
    admitted = _admitted(stem, ["snow", "paint", "rain", "wind"], page=page)
    assert isinstance(admitted, QuestionSuggestion)
    assert (admitted.question, admitted.source_excerpt) == (stem, stem)


def test_a_stem_that_names_its_choices_in_a_sentence_is_whole() -> None:
    page = (
        "6. The store puts red lamps on shelf 30, blue lamps on shelf 40 and all others on shelf 10. "
        "Where is a blue one?\nA. shelf 30\nB. shelf 40\nC. shelf 10\nD. on no shelf"
    )
    stem = page.splitlines()[0]
    choices = ["A. shelf 30", "B. shelf 40", "C. shelf 10", "D. on no shelf"]
    copied = f"{stem} A. shelf 30 B. shelf 40 C. shelf 10 D. on no shelf"
    for written in (stem, copied):
        admitted = _admitted(written, choices, stem, page)
        assert isinstance(admitted, QuestionSuggestion)
        assert admitted.question == stem


@pytest.mark.parametrize("excerpt", [
    "so he went to ____ the well before breakfast",
    # The choices in another order than on the page.
    "so he went to _ the well before breakfast. (D) borrow (A) visit (B) paint (C) forget",
])
def test_a_stem_with_a_blank_has_its_excerpt_from_the_page(excerpt) -> None:
    stem = "The kettle was empty, so he went to _ the well before breakfast."
    admitted = _admitted(stem, WELL, excerpt)
    assert isinstance(admitted, QuestionSuggestion)
    assert admitted.source_excerpt == "The kettle was empty, so he went to\nthe well before breakfast"
    without_blank = _admitted("The kettle was empty, so he went to the well before breakfast.", WELL, excerpt)
    assert without_blank is AdmissionRejection.EXCERPT_NOT_IN_SOURCE


def test_a_japanese_sentence_gets_its_blank_back() -> None:
    page = "問題2 最もよいものを選びなさい。\n7 雨が降ったので、庭の花が\nいた。\n1 咲いて 2 折れて 3 鳴いて 4 走って"
    choices = ["1 咲いて", "2 折れて", "3 鳴いて", "4 走って"]
    admitted = _admitted("雨が降ったので、庭の花が1 咲いて 2 折れて 3 鳴いて 4 走っていた。", choices, page=page)
    assert isinstance(admitted, QuestionSuggestion)
    assert admitted.question == "雨が降ったので、庭の花が____いた。"
    assert admitted.source_excerpt == "雨が降ったので、庭の花が\nいた"
