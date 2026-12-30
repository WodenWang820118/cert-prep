from __future__ import annotations

import pytest

from cert_prep_backend.authoring.domain.cloze_sentence import sentence_with_choices


@pytest.mark.parametrize("blank", ["41", "(41)", "（41)", "【41】", "４１", "\n41\n"])
def test_each_choice_stands_in_the_sentence_of_the_blank(blank: str) -> None:
    passage = f"朝は寒い。猫は窓辺で{blank}眠って\nいる。昼は暖かい。"

    assert sentence_with_choices(passage, "41", ["1 まだ", "2 もう"]) == [
        "1 猫は窓辺でまだ眠っている。",
        "2 猫は窓辺でもう眠っている。",
    ]


def test_a_blank_at_the_edge_of_a_sentence_brings_the_sentence_beside_it() -> None:
    passage = "朝は寒い。猫は窓辺にいる。41、犬は庭を42。夜は二匹とも眠る。鳥は鳴く。"

    assert sentence_with_choices(passage, "41", ["1 一方"]) == ["1 猫は窓辺にいる。一方、犬は庭を42。"]
    assert sentence_with_choices(passage, "42", ["1 走る"]) == [
        "1 41、犬は庭を走る。夜は二匹とも眠る。"
    ]


@pytest.mark.parametrize("blank", ["(7)", "[ 7 ]"])
def test_english_words_stay_apart(blank: str) -> None:
    passage = f"It was cold. The cat {blank} by\nthe window all day. Then it slept."

    assert sentence_with_choices(passage, "7", ["1 sat"]) == [
        "1 The cat sat by the window all day."
    ]


def test_a_long_sentence_is_quoted_near_its_blank() -> None:
    [quoted] = sentence_with_choices("あ" * 500 + "41" + "い" * 500, "41", ["1 う"])

    assert quoted == "1 " + "あ" * 60 + "う" + "い" * 60


@pytest.mark.parametrize("passage", ["空欄の番号は読めない。", "庭は41。空は41。", "1941年と410円。"])
def test_nothing_is_quoted_when_the_place_of_the_blank_is_not_certain(passage: str) -> None:
    assert sentence_with_choices(passage, "41", ["1 広い"]) == []


@pytest.mark.parametrize(
    "passage",
    [
        "3月12日に雨が降った。猫は静かに眠っていた。",
        "第12回の会は雨で中止になった。",
        "The room opened on 2024-12-07 and the cat slept.",
        "The path is 12 km long. Nobody counted (see note 12b).",
        "The lamp costs 12.50 now.",
        "The door is 012.",
    ],
)
def test_a_number_that_belongs_to_the_text_is_no_blank(passage: str) -> None:
    assert sentence_with_choices(passage, "12", ("1 red", "2 blue")) == []


@pytest.mark.parametrize("blank", ["\n(7)\n", "\n7\n", " (7)\n", "\n[7] "])
def test_words_beside_a_line_break_stay_apart(blank: str) -> None:
    passage = f"It was cold. The cat{blank}by the window."

    assert sentence_with_choices(passage, "7", ("1 sat", "2 ran")) == [
        "1 The cat sat by the window.",
        "2 The cat ran by the window.",
    ]
