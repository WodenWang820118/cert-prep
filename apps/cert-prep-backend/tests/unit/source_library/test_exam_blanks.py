"""Where a printed line is written into a question. All text is invented."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from cert_prep_backend.authoring.domain.order_questions import has_unread_blanks
from cert_prep_backend.source_library.domain.exam_blanks import (
    LinedPage,
    PrintedLine,
    RecognizedLine,
    line_texts_with_blanks,
)
from cert_prep_backend.source_library.domain.exam_content import QuestionItemKind

INSTRUCTION = "問題2 ★に入る最もよいものを一つ選びなさい。"
CHOICES = ("1 朝", "2 昼", "3 夜", "4 朝方")
FILL = "問題4 空欄に入るものを一つ選びなさい。"
LETTERS = ("(A) 新聞", "(B) 牛乳", "(C) 音楽", "(D) 映画")


def _choices(top: float = 220) -> tuple[RecognizedLine, ...]:
    return tuple(
        RecognizedLine(text, 0, 200, top + index * 24, top + index * 24 + 20)
        for index, text in enumerate(CHOICES)
    )


def _order(
    *body: RecognizedLine, printed: tuple[PrintedLine, ...] = (), number: int = 1
) -> LinedPage:
    lines = (RecognizedLine(INSTRUCTION, 0, 420, 0, 20), *body, *_choices())
    return LinedPage(number, lines, printed)


def _written(page: LinedPage, changes: dict[int, str]) -> dict[int, tuple[str, ...]]:
    texts = tuple(changes.get(index, line.text) for index, line in enumerate(page.lines))
    return {page.page_number: texts}


def test_a_row_keeps_the_star_recognition_read() -> None:
    question = RecognizedLine("8 猫は★寝る。", 0, 400, 40, 60)
    star = question.text.index("★")
    page = _order(
        question,
        printed=(
            PrintedLine(20, 60, 60, 1, star),
            PrintedLine(70, 110, 60, 1, star),
            PrintedLine(180, 220, 60, 1, star + 1),
        ),
    )

    assert line_texts_with_blanks((page,)) == _written(page, {1: "8 猫は ____ ____ ★ ____ 寝る。"})


def test_a_missing_star_is_written_between_two_blanks() -> None:
    question = RecognizedLine("8 猫は昼に寝る。", 0, 400, 40, 60)
    page = _order(
        question,
        printed=(
            PrintedLine(20, 60, 90, None, None),
            PrintedLine(70, 110, 90, None, None),
            PrintedLine(180, 220, 90, None, None),
        ),
    )

    assert line_texts_with_blanks((page,)) == _written(
        page, {1: "8 猫は昼に寝る。 ____ ____ ★ ____"}
    )


def test_a_missing_star_is_written_at_the_end_of_a_line() -> None:
    """The gaps between the three lines are narrow. The wide one is the room after them, before
    the rest of the sentence, so the star is written at the end of the first line."""

    opening = RecognizedLine("8 猫は", 0, 100, 40, 60)
    page = _order(
        opening,
        RecognizedLine("昼に寝る。", 300, 450, 40, 60),
        printed=(
            PrintedLine(110, 150, 60, 1, len(opening.text)),
            PrintedLine(155, 195, 60, 1, len(opening.text)),
            PrintedLine(200, 240, 60, 1, len(opening.text)),
        ),
    )

    assert line_texts_with_blanks((page,)) == _written(page, {1: "8 猫は ____ ____ ____ ★"})


def test_a_missing_star_stays_between_the_blanks_of_one_place() -> None:
    question = RecognizedLine("8 私は昨日図書館で借りました。", 0, 500, 40, 60)
    page = _order(
        question,
        printed=(
            PrintedLine(70, 110, 60, 1, 4),
            PrintedLine(170, 210, 60, 1, 4),
            PrintedLine(220, 260, 60, 1, 4),
        ),
    )

    assert line_texts_with_blanks((page,)) == _written(
        page, {1: "8 私は ____ ★ ____ ____ 昨日図書館で借りました。"}
    )


def test_blanks_on_both_sides_of_wide_spaces_stay_whole() -> None:
    question = RecognizedLine("8 猫は   ★寝る。", 0, 400, 40, 60)
    page = _order(
        question,
        printed=(
            PrintedLine(60, 100, 60, 1, 6),
            PrintedLine(110, 150, 60, 1, 7),
            PrintedLine(200, 240, 60, 1, 8),
        ),
    )

    assert line_texts_with_blanks((page,)) == _written(page, {1: "8 猫は ____ ____ ★ ____ 寝る。"})


def test_a_separator_below_the_choices_is_not_a_blank() -> None:
    question = RecognizedLine("8 猫は ★ 寝る。", 0, 400, 40, 60)

    assert (
        line_texts_with_blanks((_order(question, printed=(PrintedLine(0, 400, 330, None, None),)),))
        == {}
    )


def test_a_row_on_two_lines_keeps_its_star() -> None:
    """Two lines stand on the first row and the third on the next. The wide gap is the room at
    the end of the first row."""

    opening = RecognizedLine("8 猫は", 0, 120, 40, 60)
    page = _order(
        opening,
        RecognizedLine("昼に寝る。", 0, 400, 80, 100),
        printed=(
            PrintedLine(140, 180, 60, 1, len(opening.text)),
            PrintedLine(190, 230, 60, 1, len(opening.text)),
            PrintedLine(40, 80, 100, 2, 0),
        ),
    )

    assert line_texts_with_blanks((page,)) == _written(
        page, {1: "8 猫は ____ ____ ★", 2: "____ 昼に寝る。"}
    )


def test_no_star_is_written_when_no_gap_is_as_wide_as_a_blank() -> None:
    question = RecognizedLine("8 猫は昼に寝る。", 0, 500, 40, 60)
    page = _order(
        question,
        printed=(
            PrintedLine(100, 180, 60, 1, len(question.text)),
            PrintedLine(182, 262, 60, 1, len(question.text)),
            PrintedLine(264, 344, 60, 1, len(question.text)),
        ),
    )

    assert line_texts_with_blanks((page,)) == _written(page, {1: "8 猫は昼に寝る。 ____ ____ ____"})


def test_a_line_of_the_instruction_is_not_a_blank() -> None:
    page = _order(
        RecognizedLine("8 猫は昼に寝る。", 0, 400, 40, 60),
        printed=(PrintedLine(20, 60, 10, 0, 4),),
    )

    assert line_texts_with_blanks((page,)) == {}


@pytest.mark.parametrize(
    "lines",
    [
        (
            "問題1 ことばの意味を一つ選びなさい。",
            "1 急ぐ",
            "1 速い",
            "2 遅い",
            "3 軽い",
            "4 重い",
        ),
        (
            "四月の朝、駅の前で友人と会った。",
            "二人は川沿いを歩いて、パンを買った。",
        ),
        ("品名", "値段", "りんご", "百円"),
        ("四月のノート", "天気と予定"),
    ],
    ids=("vocabulary", "passage", "table", "other material"),
)
def test_a_line_outside_an_order_or_fill_in_question_stays(lines: tuple[str, ...]) -> None:
    recognised = tuple(
        RecognizedLine(text, 0, 300, index * 24, index * 24 + 20)
        for index, text in enumerate(lines)
    )
    page = LinedPage(
        1,
        recognised,
        (
            PrintedLine(20, 60, 30, 1, 1),
            PrintedLine(0, 300, recognised[0].bottom + 30, None, None),
        ),
    )

    assert line_texts_with_blanks((page,)) == {}


def test_a_fill_in_question_gets_a_blank_in_the_middle_and_at_the_end() -> None:
    stem = "1. 彼女は毎朝を読む。"
    page = _fill_in(
        stem,
        (
            PrintedLine(80, 120, 55, 1, stem.index("を")),
            PrintedLine(220, 260, 55, 1, len(stem)),
        ),
    )

    assert line_texts_with_blanks((page,)) == _written(
        page, {1: "1. 彼女は毎朝 ____ を読む。 ____"}
    )


@pytest.mark.parametrize("stem", ["1. 水は____で沸騰する。", "1. 水は＿＿で沸騰する。"])
def test_a_blank_recognition_already_wrote_is_not_written_again(stem: str) -> None:
    at = next(index for index, character in enumerate(stem) if character in "_＿")
    page = _fill_in(stem, (PrintedLine(40, 80, 55, 1, at),))

    assert line_texts_with_blanks((page,)) == {}


def test_a_row_alone_below_the_first_fill_in_question_is_its_blank() -> None:
    texts = ("1. 彼女は毎朝この新聞を", *LETTERS)
    lines = tuple(
        RecognizedLine(text, 0, 300, row * 60, row * 60 + 20) for row, text in enumerate(texts)
    )
    page = LinedPage(1, lines, (PrintedLine(0, 60, 45, None, None),))

    assert line_texts_with_blanks((page,)) == _written(page, {0: "1. 彼女は毎朝この新聞を ____"})


def test_a_table_between_a_number_and_the_letters_gets_no_blank() -> None:
    rows = tuple(f"行{row}" for row in range(1, 10))
    texts = ("1. 次の表を見て答えなさい。", *rows, *LETTERS)
    lines = tuple(
        RecognizedLine(text, 0, 300, row * 30, row * 30 + 20) for row, text in enumerate(texts)
    )
    printed = (PrintedLine(0, 300, 52, None, None), PrintedLine(0, 300, 110, 3, 2))

    assert line_texts_with_blanks((LinedPage(1, lines, printed),)) == {}


def test_a_question_goes_on_over_the_next_page() -> None:
    first = LinedPage(
        1,
        (
            RecognizedLine(INSTRUCTION, 0, 400, 0, 20),
            RecognizedLine("8 猫は", 0, 120, 40, 60),
        ),
        (),
    )
    second_lines = (RecognizedLine("昼に寝る。", 0, 200, 40, 60), *_choices())
    second = LinedPage(
        2,
        second_lines,
        (PrintedLine(40, 90, 60, 0, len(second_lines[0].text)),),
    )

    assert line_texts_with_blanks((first, second)) == {
        2: ("昼に寝る。 ____", *(line.text for line in second_lines[1:]))
    }


@pytest.mark.parametrize(
    ("stem", "whole"),
    [
        ("猫は ____、____、★、____ 寝る。", True),
        ("猫は ____,____,★,____ 寝る。", True),
        ("猫は ____ 、 ____ , ★ , ____ 寝る。", True),
        ("猫は ____、★、____ 寝る。", False),
    ],
)
def test_a_comma_can_stand_between_the_places_of_a_row(stem: str, whole: bool) -> None:
    question = SimpleNamespace(
        question=stem,
        choices=("朝", "昼", "夜", "朝方"),
        item_kind=QuestionItemKind.WORD_ORDER,
    )

    assert has_unread_blanks(question) is (not whole)


def _fill_in(stem: str, printed: tuple[PrintedLine, ...]) -> LinedPage:
    lines = (
        RecognizedLine(FILL, 0, 400, 0, 20),
        RecognizedLine(stem, 0, 400, 40, 60),
        *(
            RecognizedLine(text, 0, 200, 80 + index * 24, 100 + index * 24)
            for index, text in enumerate(LETTERS)
        ),
    )
    return LinedPage(1, lines, printed)
