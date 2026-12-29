"""Invented pages with the errors of text recognition, and pages that hold no question."""

from itertools import product
import json

import pytest

from cert_prep_backend.source_library.domain.exam_content import (
    ContentProfile,
    QuestionItemKind,
    classify_exam_text,
    parse_jlpt_question_blocks,
)


def _question(number="７", stem="小舟を岸につないだ。", choices=None):
    choices = choices or ("こぶね", "こふね", "おぶね", "おふね")
    return f"{number}{stem}\nI{choices[0]}2{choices[1]}3{choices[2]}4{choices[3]}"


@pytest.mark.parametrize("choice_count", range(4))
def test_incomplete_item_cannot_consume_a_glued_next_question(choice_count):
    incomplete = "７書きかけの問い。\n" + "I甲2乙3丙"[: choice_count * 2]
    text = incomplete + "\n" + _question("８")
    blocks = parse_jlpt_question_blocks(text=text, page_number=1)
    assert [(b.source_question_number, b.stem, b.choices) for b in blocks] == [
        ("8", "小舟を岸につないだ。", ("1 こぶね", "2 こふね", "3 おぶね", "4 おふね"))
    ]


@pytest.mark.parametrize(
    "leading", ["問題Ⅰ 読み方を答えてください。", "問題Ⅰ 読み方を選びなさい。"]
)
def test_prefix_removal_keeps_questions_before_a_second_section(leading):
    second = "問題２ 次の文の空欄に入る語を選びなさい。"
    text = f"{leading}\n{_question()}\n{second}\n{_question('８', '明日は港へ行く。')}"
    blocks = parse_jlpt_question_blocks(text=text, page_number=1)
    assert [b.source_question_number for b in blocks] == ["7", "8"]
    assert [b.section_instruction for b in blocks] == [leading, second]
    assert blocks[0].source_excerpt.startswith("７")
    assert blocks[1].stem == "明日は港へ行く。"


def test_later_prompt_cannot_strip_questions_after_page_furniture():
    text = "練習の記録\n" + _question() + "\n問題２ 次の文の語を選びなさい。\n" + _question("８")
    blocks = parse_jlpt_question_blocks(text=text, page_number=1)
    assert [b.source_question_number for b in blocks] == ["7", "8"]


def test_recovered_group_prompt_controls_classification():
    text = "問題Ⅰ 次の文の空欄に入る語を選びなさい。\n" + _question()
    blocks = parse_jlpt_question_blocks(text=text, page_number=1)
    assert blocks[0].item_kind == QuestionItemKind.GROUPED_QUESTION
    classification = classify_exam_text(text)
    assert classification.content_profile == ContentProfile.JLPT_GROUPED
    assert json.loads(classification.detail)["grouped_prompt_count"] == 1


def test_classification_counts_questions_of_all_forms():
    heading = "問題Ⅰ 次の文の空欄に入る語を選びなさい。"
    text = heading + "\n7 小舟を岸につないだ。\n1 甲\n2 乙\n3 丙\n4 丁\n"
    text += _question("８") + "\n" + _question("９")
    classification = classify_exam_text(text)
    assert classification.content_profile == ContentProfile.JLPT_GROUPED
    assert json.loads(classification.detail)["question_block_count"] == 3


@pytest.mark.parametrize(
    "stem", ["解答用紙", "解答欄", "受験番号", "氏名", "配点表", "得点表", "ページ ９"]
)
def test_rejects_administrative_page_furniture(stem):
    assert parse_jlpt_question_blocks(text=_question(stem=stem), page_number=1) == []


@pytest.mark.parametrize(
    "stem",
    [
        "氏名をゆっくり書いた。",
        "受験番号は後で調べる。",
        "解答用紙を配った。",
        "得点表を壁に張る。",
    ],
)
def test_furniture_words_inside_a_real_sentence_remain_content(stem):
    blocks = parse_jlpt_question_blocks(text=_question(stem=stem), page_number=1)
    assert len(blocks) == 1
    assert blocks[0].stem == stem


@pytest.mark.parametrize("value", ["９９", "・－？", "（９９）"])
@pytest.mark.parametrize("index", range(4))
def test_rejects_numeric_and_punctuation_only_choice_cells(value, index):
    choices = ["こぶね", "こふね", "おぶね", "おふね"]
    choices[index] = value
    assert parse_jlpt_question_blocks(text=_question(choices=choices), page_number=1) == []


@pytest.mark.parametrize("suffix", [" ２番", " 質問 ２", " ２ 番 ふりがな"])
def test_rejects_listening_rows_used_as_stems(suffix):
    text = _question(stem="荷物を並べる" + suffix)
    assert parse_jlpt_question_blocks(text=text, page_number=1) == []


def test_rejects_annotation_list_misread_as_choices():
    text = (
        "７語句の説明 （注\n1 ）舟：小型の船 （注\n2 ）岸：水辺 （注\n"
        "3 ）綱：太い縄 （注\n4 ）結ぶ：つなぐ"
    )
    assert parse_jlpt_question_blocks(text=text, page_number=1) == []


@pytest.mark.parametrize("index", range(4))
def test_rejects_a_complete_item_embedded_in_a_choice(index):
    choices = ["こぶね", "こふね", "おぶね", "おふね"]
    choices[index] += " ８次の荷物を調べた。1甲2乙3丙4丁"
    assert parse_jlpt_question_blocks(text=_question(choices=choices), page_number=1) == []


def test_rejects_a_first_choice_that_restarts_after_a_question_sentence():
    text = _question(choices=("倉庫では何を運ぶか。 Iこぶね", "こふね", "おぶね", "おふね"))
    assert parse_jlpt_question_blocks(text=text, page_number=1) == []


def test_rejects_a_nested_complete_item_without_sentence_punctuation():
    text = _question(choices=("こぶね", "こふね", "おぶね", "おふね ８荷物の名前は 1甲2乙3丙4丁"))
    assert parse_jlpt_question_blocks(text=text, page_number=1) == []


def test_real_wording_with_ordinals_and_numbers_stays_valid():
    blocks = parse_jlpt_question_blocks(
        text="７船団の２番目の舟を選ぶ。\nI 数は９９個\n2 ２番目\n3 ページを開く\n4 配点を調べる",
        page_number=1,
    )
    assert len(blocks) == 1
    assert blocks[0].choices[0] == "1 数は９９個"


@pytest.mark.parametrize(
    "glued_question",
    [
        "７彼は読み方を習った。\nI正しい2誤り3不明4ほか",
        "７彼は読み方を（　）\nI習った2教えた3忘れた4覚えた",
    ],
)
def test_section_instruction_stops_at_a_glued_question_start(glued_question):
    from cert_prep_backend.authoring.domain.reading_solver import section_asks_for_reading

    heading = "問題Ⅰ 文章の内容について答えてください"
    blocks = parse_jlpt_question_blocks(text=f"{heading}\n{glued_question}", page_number=1)
    assert [b.source_question_number for b in blocks] == ["7"]
    assert "読み方" not in (blocks[0].section_instruction or "")
    assert not section_asks_for_reading(blocks[0].section_instruction)


@pytest.mark.parametrize(
    "continuation",
    ["読み方として最もよいものを選びなさい。", "4つの中から読み方を選びなさい。"],
)
def test_wrapped_instruction_lines_are_still_collected(continuation):
    from cert_prep_backend.authoring.domain.reading_solver import section_asks_for_reading

    text = f"問題１ 次の言葉について\n{continuation}\n{_question()}"
    blocks = parse_jlpt_question_blocks(text=text, page_number=1)
    assert [b.source_question_number for b in blocks] == ["7"]
    assert section_asks_for_reading(blocks[0].section_instruction)


@pytest.mark.parametrize(
    "noise",
    ["１ 甲 ２ 乙 ３ 丙 " * 300, "１ 甲\n２ 乙\n３ 丙\n" * 100, "I甲2乙3丙" * 300],
)
def test_noisy_labels_without_a_fourth_choice_do_not_backtrack(noise):
    import time

    started = time.perf_counter()
    parse_jlpt_question_blocks(text="７問い。\n" + noise, page_number=1)
    assert time.perf_counter() - started < 2.0


@pytest.mark.parametrize(
    "choices",
    [
        ("日本", "中国", "韓国", "台湾"),
        ("人間", "動物", "植物", "鉱物"),
        ("日曜日", "月曜日", "火曜日", "水曜日"),
        ("年金", "給料", "貯金", "税金"),
    ],
)
def test_glued_labels_before_words_that_start_with_counter_characters(choices):
    text = _question("７", "明日はどこへ行くか。", choices)
    blocks = parse_jlpt_question_blocks(text=text, page_number=1)
    assert [(b.source_question_number, b.choices) for b in blocks] == [
        ("7", tuple(f"{i} {word}" for i, word in enumerate(choices, start=1)))
    ]


def _probe_cases():
    cases = []
    for continuation, field in product(("3人です。", "1.5倍です。"), range(5)):
        fields = ["報告の内容はどれか。", "人数は三人", "人数は五人", "割合は半分", "割合は同じ"]
        fields[field] = f"記録によると\n{continuation}"
        cases.append((f"wrap-{continuation}-{field}", "48", fields, None, False))
    for field in (0, 1, 4):
        fields = ["生徒は何をするか。", "本を読む", "紙を配る", "黒板を消す", "窓を開ける"]
        fields[field] = "先生に\n質問する"
        cases.append((f"verb-{field}", "48", fields, None, False))
    for phrase in ("前の問題1 を確認する", "正しい答えを選んでください"):
        for field in range(1, 5):
            fields = ["係の人は何と言ったか。", "図を見る", "表を読む", "式を書く", "本を閉じる"]
            fields[field] = phrase
            cases.append((f"choice-{phrase}-{field}", "48", fields, None, False))
    reading = ["庭に苗を植えた。", "うえた", "うえだ", "ういた", "うれた"]
    cases.extend(
        [
            ("unseparated", "7", reading, "問題1漢字の読み方を答えてください。", False),
            (
                "wrapped-instruction",
                "7",
                reading,
                "問題1 下線の言葉について、\n1・2・3・4から正しい読み方を選びなさい。",
                False,
            ),
            (
                "fullwidth-content",
                "48",
                ["問い。", "合計２個を買う", "三個を買う", "四個を買う", "五個を買う"],
                None,
                True,
            ),
            (
                "wrapped-stem",
                "48",
                ["来場者は\n16人です。", "正しい", "誤り", "不明", "ほか"],
                None,
                False,
            ),
            (
                "wrapped-ordinal",
                "48",
                ["問い。", "合計を\n2番目の欄に書く", "乙", "丙", "丁"],
                None,
                False,
            ),
            (
                "quoted-request",
                "48",
                ["「正しい答えを選んでください」と誰が言ったか。", "甲", "乙", "丙", "丁"],
                None,
                False,
            ),
            ("inline-heading", "7", reading, "問題1 読み方を答えてください。", True),
        ]
    )
    return cases


@pytest.mark.parametrize("case", _probe_cases(), ids=lambda case: case[0])
def test_numbers_and_requests_in_the_text_split_no_question(case):
    _, number, fields, instruction, inline = case
    separator = " " if inline else "\n"
    text = separator.join(
        [f"{number} {fields[0]}", *(f"{i} {choice}" for i, choice in enumerate(fields[1:], 1))]
    )
    if instruction:
        text = instruction + separator + text
    (block,) = parse_jlpt_question_blocks(text=text, page_number=1)
    assert block.source_question_number == number
    assert block.stem == " ".join(fields[0].split())
    assert block.choices == tuple(
        f"{i} {' '.join(value.split())}" for i, value in enumerate(fields[1:], 1)
    )
    assert block.section_instruction == (" ".join(instruction.split()) if instruction else None)


def _item(number, *, glued=False):
    return f"{number}{'' if glued else ' '}問い。\n1 甲\n2 乙\n3 丙\n4 丁"


@pytest.mark.parametrize("extra", [1, 2, 3])
def test_numbers_of_both_forms_on_a_page_are_all_read(extra):
    text = "\n".join(
        [_item(8), *(_item(9 + i, glued=True).replace("\n1 ", "\nI") for i in range(extra))]
    )
    blocks = parse_jlpt_question_blocks(text=text, page_number=1)
    assert [block.source_question_number for block in blocks] == [
        str(8 + i) for i in range(extra + 1)
    ]


@pytest.mark.parametrize(
    "suffix",
    [
        "\n9 未完。\n1 甲\n2 乙\n3 丙",
        "\n3人です。\n1.5倍です。\n16人です。",
    ],
)
def test_other_numbers_below_a_question_are_no_question(suffix):
    blocks = parse_jlpt_question_blocks(text=_item(8) + suffix * 3, page_number=1)
    assert [block.source_question_number for block in blocks] == ["8"]


def test_choices_without_a_number_below_a_question_leave_the_end_of_its_last_choice_open():
    text = _item(8) + "\n説明に 9 問い。\n1 甲\n2 乙\n3 丙\n4 丁"
    assert parse_jlpt_question_blocks(text=text, page_number=1) == []
