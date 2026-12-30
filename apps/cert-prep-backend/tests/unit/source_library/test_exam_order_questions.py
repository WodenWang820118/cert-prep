"""The text below an instruction that asks for the choice at the star. All text is invented."""

from __future__ import annotations

import pytest

from cert_prep_backend.source_library.domain.exam_order_questions import order_question_texts
from cert_prep_backend.source_library.domain.exam_pages import ExamPage

STAR = "問題6 次の文の★に入る最もよいものを、1・2・3・4から一つ選びなさい。"
WORDS = "1 池の\n2 白い\n3 鳥が\n4 そばで"
FIRST = f"36 朝の公園では\n★\n歌っている。\n{WORDS}"
SECOND = f"37 夕方になると\n帰っていく。\n{WORDS}"
GRAMMAR = "問題7 次の文の( )に入れるのに最もよいものを、1・2・3・4から一つ選びなさい。"
THIRD = f"38 雨が( )出かけた。\n{WORDS}"


def _texts(*pages: str) -> dict[int, str]:
    return order_question_texts(
        [ExamPage(number, number - 1, text) for number, text in enumerate(pages, 1)]
    )


def test_it_goes_on_over_the_page_up_to_the_next_instruction() -> None:
    texts = _texts(f"{THIRD}\n{STAR}\n{FIRST}", f"{SECOND}\n{GRAMMAR}\n{THIRD}")

    assert texts == {1: FIRST, 2: SECOND}


def test_the_next_instruction_ends_it_also_without_its_heading() -> None:
    lost_heading = GRAMMAR.removeprefix("問題7 ")

    texts = _texts(f"{STAR}\n{FIRST}\n{lost_heading}\n{THIRD}")

    assert FIRST in texts[1]
    assert "38" not in texts[1]


@pytest.mark.parametrize(
    "instruction",
    [
        "もんだい4 つぎの ぶんしょうを よんで、しつもんに こたえて ください。",
        "練習三 次の質問に答えなさい。",
        "もんだい4 ( )に なにを いれますか。いちばん いい ものを えらんで ください。",
    ],
)
def test_the_next_instruction_ends_it_whatever_it_asks_for(instruction: str) -> None:
    texts = _texts(f"{STAR}\n{FIRST}\n{instruction}\n{THIRD}")

    assert FIRST in texts[1]
    assert "38" not in texts[1]


@pytest.mark.parametrize(
    "instruction",
    [
        "もんだい3 ★に はいる ものは どれですか。\n1・2・3・4から いちばん いい ものを 一つ えらんで ください。",
        "練習二 次の文の☆のところに入れるのに最もよいものを\n一つ選んでください。",
        "問題6 次の文の ★ に入る最もよいものを、1234からーつえらびなさい。(1*5)",
    ],
)
def test_the_instruction_can_be_put_and_broken_in_other_ways(instruction: str) -> None:
    assert FIRST in _texts(f"{instruction}\n{FIRST}")[1]


@pytest.mark.parametrize(
    "instruction",
    [
        GRAMMAR,
        "★印の問題は少し難しい。問題7 次の文の( )に入れるものを一つ選びなさい。",
        "☆に注意すること。",
    ],
)
def test_another_instruction_has_no_such_text(instruction: str) -> None:
    assert _texts(f"{instruction}\n{THIRD}") == {}


def test_a_recording_has_none() -> None:
    assert order_question_texts([ExamPage(None, 0, f"{STAR}\n{FIRST}")]) == {}
