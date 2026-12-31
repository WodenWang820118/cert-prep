"""The questions of invented booklet pages, in the ways exam papers print them and text recognition
gives them back."""

from __future__ import annotations

import re
from time import perf_counter

import pytest

from cert_prep_backend.source_library.domain.exam_pages import ExamPage
from cert_prep_backend.source_library.domain.exam_questions import (
    ExamQuestions,
    read_exam_questions,
)

LIBRARY = (
    "駅前の図書館は、来月から夜九時まで開くことになったと、市の広報に書いてあった。\n"
    "これまでは仕事帰りに寄れないという声が多く、開館の延長が長く望まれていたのである。"
)
# A page needs lines of this length to show which of its lines are full.
FULL_LINE = "図書館の職員によると、利用者の数は去年の同じ月と比べて一割ほど増えていて、席が足りない日もあるという"
VOCABULARY = "問題2 次の文の（）に入れるのに最もよいものを、1・2・3・4から一つ選びなさい。"
READING = "問題10 次の文章を読んで、後の問いに対する答えとして最もよいものを、1・2・3・4から一つ選びなさい。"
SEVERAL = (
    "問題8 次の(1)から(2)の文章を読んで、答えとして最もよいものを、1・2・3・4から一つ選びなさい。"
)
CHOICES = ("仕事帰りに寄れる", "本が増える", "駅が近い", "無料である")
LABELLED = "\n".join(f"{label} {choice}" for label, choice in enumerate(CHOICES, 1))


def _read(*pages: str) -> ExamQuestions:
    return read_exam_questions(
        [ExamPage(page_number, page_number - 1, text) for page_number, text in enumerate(pages, 1)]
    )


def _found(read: ExamQuestions) -> list[tuple[int, str, tuple[str, ...]]]:
    return [(q.number, q.stem, q.choices) for q in read.questions]


@pytest.mark.parametrize(
    "number", ["45", "45.", "45．", "45）", "45)", "（45）", "(45)", "４５", "４５）", "45.）"]
)
@pytest.mark.parametrize("separator", ["", " ", "\n"])
def test_a_number_is_printed_in_several_forms(number: str, separator: str) -> None:
    read = _read(f"{VOCABULARY}\n{number}{separator}職員は何と言ったか。\n{LABELLED}")

    assert _found(read) == [(45, "職員は何と言ったか。", CHOICES)]


def test_a_number_in_front_of_a_quantity_is_the_next_question() -> None:
    read = _read(
        f"7 職員は何と言ったか。\n{LABELLED}\n82年で建て直されたのはなぜか。\n{LABELLED}\n9 なぜか。\n{LABELLED}"
    )

    assert [(q.number, q.stem) for q in read.questions][1] == (8, "2年で建て直されたのはなぜか。")


@pytest.mark.parametrize(
    "choices",
    [
        "仕事帰りに寄れる\n2 本が増える\n3 駅が近い\n4 無料である",
        "1 仕事帰りに寄れる\n本が増える\n3 駅が近い\n4 無料である",
        "1 仕事帰りに寄れる\n2 本が増える\n駅が近い\n4 無料である",
        "1 仕事帰りに寄れる\n2 本が増える\n3 駅が近い\n無料である",
    ],
)
def test_one_lost_label_is_filled_in_where_the_lines_show_the_choice(choices: str) -> None:
    read = _read(
        f"{READING}\n{LIBRARY}\n{FULL_LINE}\n52 なぜか。\n{choices}\n53 何が増えたか。\n{LABELLED}"
    )

    assert _found(read) == [(52, "なぜか。", CHOICES), (53, "何が増えたか。", CHOICES)]


def test_a_first_choice_without_its_label_can_go_on_over_a_line() -> None:
    first = f"{FULL_LINE}\nと聞いたから"
    others = "2 本が増えるので、読みたいものがすぐに見つかるから\n3 駅が近いから\n4 無料だから"
    read = _read(f"{READING}\n{LIBRARY}\n52 なぜか。\n{first}\n{others}")

    ((_, stem, choices),) = _found(read)
    assert (stem, choices[0]) == ("なぜか。", " ".join(first.split()))


@pytest.mark.parametrize(
    "lines",
    [
        # Two labels are lost.
        "52 なぜか。\n仕事帰りに寄れる\n2 本が増える\n駅が近い\n4 無料である",
        # The line above the second choice belongs to the question.
        "52 次の会話を読んで答えなさい。\n「図書館は夜も開くそうだ。」と言った。\n2 本が増える\n3 駅が近い\n4 無料である",
        # No line is left for the stem.
        "52 なぜか\n2 本が増える\n3 駅が近い\n4 無料である",
    ],
)
def test_without_certain_choices_there_is_no_question_but_a_count(lines: str) -> None:
    read = _read(f"{READING}\n{LIBRARY}\n{FULL_LINE}\n{lines}\n53 何が増えたか。\n{LABELLED}")

    assert [q.number for q in read.questions] == [53]
    assert sum(count for _, count in read.unreadable) == 1


@pytest.mark.parametrize(
    "printed",
    [
        "1 仕事帰りに寄れる 2 本が増える 3 駅が近い 4 無料である",
        "1仕事帰りに寄れる2本が増える3駅が近い4無料である",
        "仕事帰りに寄れる2本が増える3駅が近い4無料である",
        "1 仕事帰りに寄れる 2 本が増える\n3 駅が近い 4 無料である",
        "仕事帰りに寄れる2 本が増える\n3 駅が近い4 無料である",
        "1 仕事帰りに寄れる\n3 駅が近い\n2 本が増える\n4 無料である",
    ],
)
def test_choices_in_columns(printed: str) -> None:
    read = _read(f"{VOCABULARY}\n7 なぜか。\n{printed}\n8 何が増えたか。\n{printed}")

    assert _found(read) == [(7, "なぜか。", CHOICES), (8, "何が増えたか。", CHOICES)]


def test_a_quantity_in_a_choice_is_no_label() -> None:
    choices = (
        "費用は6000円を2泊分",
        "費用は6000円を3泊分",
        "費用は7000円を2泊分",
        "費用は7000円を3泊分",
    )
    labelled = "\n".join(f"{label}{choice}" for label, choice in enumerate(choices, 1))

    assert _found(_read(f"65 いくらになるか。\n{labelled}")) == [(65, "いくらになるか。", choices)]


def test_a_stem_goes_on_over_several_lines_with_numbers() -> None:
    stem = "3階の窓口では何でも（\n）。本を返す人は\n4月から裏の入口を使ってください。"
    read = _read(f"{VOCABULARY}\n35 {stem}\n{LABELLED}")

    assert _found(read) == [(35, " ".join(stem.split()), CHOICES)]


def test_notes_are_no_choices() -> None:
    noted = (
        "この本は難しい（注\n1）と言う人がいて、読む人は多くない。貸出機（注\n2）で借りる人もいる。\n"
        "予約（注\n3）をした人が先で、書庫（注\n4）の本は翌日になる。"
    )
    read = _read(f"{READING}\n{LIBRARY}\n{noted}\n18\n{LIBRARY}\n52 なぜか。\n{LABELLED}")

    assert _found(read) == [(52, "なぜか。", CHOICES)]


def test_passage_numbers_and_dates_are_no_questions() -> None:
    read = _read(
        f"{SEVERAL}\n(1)\n{LIBRARY}\n50年前にできた館である。\n46 なぜか。\n{LABELLED}\n"
        f"(2)\n{LIBRARY}\n47 何が増えたか。\n{LABELLED}"
    )

    assert _found(read) == [(46, "なぜか。", CHOICES), (47, "何が増えたか。", CHOICES)]


def test_the_choices_of_a_listening_question_have_no_question() -> None:
    read = _read(
        f"{VOCABULARY}\n7 なぜか。\n{LABELLED}",
        f"聴解\n問題1 問題1では、まず質問を聞いてください。\n1番\n{LABELLED}\n2番\n{LABELLED}",
        f"3番\n{LABELLED}",
    )

    assert _found(read) == [(7, "なぜか。", CHOICES)]


def test_the_first_listening_question_stands_in_the_instruction() -> None:
    read = _read(
        "問題5 では、長めの話をききます。メモをとってもかまいません。\n1 番\n"
        "まず話を聞いてください。それから、質問を聞いて、一つ選んでください。\n1）3\n質問1\n"
        f"{LABELLED}\n質問2\n{LABELLED}"
    )

    assert _found(read) == []


def test_a_question_goes_on_over_a_page_without_the_print_around_it() -> None:
    head = "言語知識（文法）読解"
    first = f"{head}\n{VOCABULARY}\n{FULL_LINE}\n7 なぜか。\n1 仕事帰りに寄れる\n2 本が増える\n13"
    second = f"{head}\n3 駅が近い\n4 無料である\n8 何が増えたか。\n{LABELLED}\n14"
    third = f"{head}\n9 どれか。\n{LABELLED}\n15"
    read = _read(first, second, third)

    assert _found(read) == [
        (7, "なぜか。", CHOICES),
        (8, "何が増えたか。", CHOICES),
        (9, "どれか。", CHOICES),
    ]
    assert [q.page.page_number for q in read.questions] == [1, 2, 3]
    assert read.questions[0].excerpt == f"7 なぜか。\n{LABELLED}"


def test_the_last_choice_ends_above_the_next_passage() -> None:
    read = _read(f"{SEVERAL}\n(1)\n{LIBRARY}\n46 なぜか。\n{LABELLED}\n(2)\n{LIBRARY}\n{LIBRARY}")

    assert _found(read) == [(46, "なぜか。", CHOICES)]
    assert read.questions[0].excerpt.endswith("4 無料である")


@pytest.mark.parametrize(
    ("others", "last"),
    [
        # The next line opens with a small letter, or has the ending of the other choices.
        (("a shared key", "a plain handshake", "a fixed secret"), "a handshake followed by\nan encrypted session"),
        (("安いから", "広いから", "静かだから"), "夜の九時まで開館して\nいて寄りやすいから"),
        (("安い。", "広い。", "静かだ。"), "夜の九時まで開館して\nいて寄りやすい。"),
        (("安い", "広い", "静か"), "夜の九時まで開いてい\nる"),
    ],
)
def test_a_last_choice_that_goes_on_in_the_next_line_is_whole(
    others: tuple[str, ...], last: str
) -> None:
    choices = "\n".join(f"{label} {text}" for label, text in enumerate((*others, last), 1))
    for below in ("", f"\n8 どれか。\n{LABELLED}", f"\n問題3 次の文を読んで選びなさい。\n8 どれか。\n{LABELLED}"):
        read = _read(f"{VOCABULARY}\n7 なぜか。\n{choices}{below}")

        assert _found(read)[0] == (7, "なぜか。", (*others, " ".join(last.split())))


@pytest.mark.parametrize(
    "below",
    [
        "いるから",
        "図書館だより",
        "16",
        "-5",
        "いるから\n1 はやい\n2 おそい",
        # It can go on for one line, or stand above a title.
        f"いる施設\n{LIBRARY}",
    ],
)
def test_a_last_choice_with_an_open_end_gives_no_question(below: str) -> None:
    choices = "1 安い\n2 広い\n3 静か\n4 夜の九時まで開館して"
    read = _read(f"{VOCABULARY}\n7 なぜか。\n{choices}\n{below}\n8 どれか。\n{LABELLED}")

    assert [q.number for q in read.questions] == [8]
    assert dict(read.unreadable) == {"end_of_choice_not_found": 1}


@pytest.mark.parametrize(
    "below",
    [
        "(2)次の文章は、図書館の広報から取ったものである。",
        "町の図書館が来月から夜九時まで開くことになった",
        "1 はやい\n2 おそい",
        "第二部 読解",
        "Part 2",
        "Section 3: Reading",
        "continued on next page",
        "page 2 of 5",
    ],
)
def test_a_last_choice_ends_above_what_cannot_go_on_with_it(below: str) -> None:
    choices = "1 安い\n2 広い\n3 静か\n4 夜の九時まで開館"
    read = _read(f"{VOCABULARY}\n7 なぜか。\n{choices}\n{below}")

    assert _found(read) == [(7, "なぜか。", ("安い", "広い", "静か", "夜の九時まで開館"))]


def test_a_last_choice_ends_above_a_title_when_another_choice_has_a_longer_line() -> None:
    others = ("安い", "職員の数が多く、席が足りる", "静か")
    choices = "\n".join(f"{label} {text}" for label, text in enumerate((*others, "夜も開く"), 1))
    read = _read(f"{VOCABULARY}\n7 なぜか。\n{choices}\n図書館だより\n{LIBRARY}")

    assert _found(read) == [(7, "なぜか。", (*others, "夜も開く"))]
    # A phrase with an open end is no choice, however short its line is.
    open_end = choices.replace("夜も開く", "夜も開いて")
    assert _found(_read(f"{VOCABULARY}\n7 なぜか。\n{open_end}\nいる施設\n{LIBRARY}")) == []


def test_a_last_choice_beside_labels_without_a_text_gives_no_question() -> None:
    assert _found(_read(f"{VOCABULARY}\n7 なぜか。\n1\n2\n3\n4 夜も開く\n図書館だより\n{LIBRARY}")) == []


def test_the_name_of_a_section_can_be_the_text_of_a_choice() -> None:
    choices = ("Section 1", "Part 2", "Section 3", "It is described in\nSection 4")
    labelled = "\n".join(f"{label} {choice}" for label, choice in enumerate(choices, 1))
    read = _read(f"7 Where?\n{labelled}")

    assert _found(read) == [(7, "Where?", (*choices[:3], "It is described in Section 4"))]


@pytest.mark.parametrize(
    ("stem", "last", "section"),
    [
        ("Where is the diagram?", "The full table is under", "Section 2.1"),
        ("Where is the diagram?", "It is in", "Section 2.1."),
        ("Where is the diagram?", "Refer to", "Section 2.1 of the guide."),
        ("Where can readers find the complete list of terms?", "It is in", "Section 2.1.3"),
    ],
)
def test_a_section_number_can_continue_the_last_choice(stem: str, last: str, section: str) -> None:
    text = f"7 {stem}\n1 On page 6\n2 On page 7\n3 Near the table\n4 {last}\n{section}"
    (question,) = _read(text).questions

    assert question.choices[-1] == f"{last} {section}"
    assert question.excerpt == text


def test_a_subsection_below_a_short_choice_can_also_be_a_heading() -> None:
    read = _read(
        "7 Where can readers find the complete list of terms?\n"
        "1 On page 6\n2 On page 7\n3 Near the table\n4 At the end\nSection 2.1"
    )

    assert not read.questions
    assert dict(read.unreadable) == {"end_of_choice_not_found": 1}


@pytest.mark.parametrize("last", ["check in", "look forward to"])
@pytest.mark.parametrize("footer", ["page 2 of 5", "continued on the next page"])
def test_a_footer_never_completes_a_phrase(last: str, footer: str) -> None:
    text = f"7 Which phrase fits?\n1 walk out\n2 take off\n3 sit down\n4 {last}"
    (question,) = _read(f"{text}\n{footer}").questions

    assert question.choices[-1] == last
    assert question.excerpt == text


def test_the_other_choices_tell_a_page_reference_from_a_footer() -> None:
    read = _read(
        "7 Which direction is printed next to the diagram?\n"
        "1 Turn to page 1 of 5\n2 Turn to page 3 of 5\n3 Turn to page 4 of 5\n"
        "4 Turn to\npage 2 of 5"
    )

    assert read.questions[0].choices[-1] == "Turn to page 2 of 5"


def test_the_ending_shared_by_all_choices_precedes_a_heading() -> None:
    read = _read("7 Which phrase fits?\n1 log in\n2 turn in\n3 go in\n4 plug in\nSection 2.1")

    assert read.questions[0].choices[-1] == "plug in"


def test_a_preposition_can_end_a_choice_when_another_ends_with_one_too() -> None:
    read = _read("7 Which phrase fits?\n1 check out\n2 turn up\n3 go under\n4 go in\nSection 2.1")

    assert not read.questions
    assert dict(read.unreadable) == {"end_of_choice_not_found": 1}


@pytest.mark.parametrize("separator", [" ", "\n"])
def test_the_four_choices_can_all_be_page_references(separator: str) -> None:
    text = (
        "7 Where is the chart?\n1 page 1 of 5\n2 page 2 of 5\n3 page 3 of 5\n"
        f"4{separator}page 4 of 5"
    )
    (question,) = _read(text).questions

    assert question.choices == tuple(f"page {number} of 5" for number in range(1, 5))
    assert question.excerpt == text


def test_a_page_reference_next_to_its_label_is_a_choice() -> None:
    text = "7 Where is the chart?\n1 inside the cover\n2 in the index\n3 on the back\n4 page 2 of 5"

    assert _read(text).questions[0].choices[-1] == "page 2 of 5"


def test_a_footer_alone_is_no_choice() -> None:
    assert not _read("7 Which word fits?\n1 on\n2 off\n3 up\n4\npage 2 of 5").questions


def test_a_footer_after_an_open_bracket_leaves_the_choice_uncertain() -> None:
    read = _read("7 Which word fits?\n1 on\n2 off\n3 up\n4 down (\npage 2 of 5")

    assert not read.questions
    assert dict(read.unreadable) == {"end_of_choice_not_found": 1}


def test_a_negative_number_is_the_text_of_a_choice() -> None:
    read = _read("48 計算の結果はいくつか。\n1 10\n2 5\n3 0\n4\n-5")

    assert _found(read) == [(48, "計算の結果はいくつか。", ("10", "5", "0", "-5"))]


def test_the_same_stem_on_top_of_two_pages_is_read_on_both() -> None:
    def item(number: int) -> str:
        return f"{number} Select the correct option.\n1 near\n2 far\n3 high\n4 low"

    read = _read(f"{item(1)}\n{item(2)}", item(3))

    assert [q.number for q in read.questions] == [1, 2, 3]


@pytest.mark.parametrize(
    "stem",
    [
        "Select the correct option\nfrom the list below",
        "Select the correct option\n",
        "A truck leaves B through C for D.\nWhere does it go?",
    ],
)
def test_a_stem_of_several_lines_on_top_of_two_pages_is_read_on_both(stem: str) -> None:
    choices = "1 near\n2 far\n3 high\n4 low"
    read = _read(f"1 {stem}\n{choices}", f"2 {stem}\n{choices}\n3 Where?\n{choices}")

    assert [(q.number, q.stem) for q in read.questions] == [
        (1, " ".join(stem.split())),
        (2, " ".join(stem.split())),
        (3, "Where?"),
    ]


def test_choices_that_start_with_a_number_stand_on_one_line() -> None:
    read = _read("7 How many?\n1 10 items 2 20 items 3 30 items 4 40 items 8 And now? 1 1 item 2 2 items 3 3 items 4 4 items")

    assert _found(read) == [
        (7, "How many?", ("10 items", "20 items", "30 items", "40 items")),
        (8, "And now?", ("1 item", "2 items", "3 items", "4 items")),
    ]


def test_a_first_question_below_a_heading_without_an_instruction_is_read() -> None:
    choices = ("Please choose the right tool.", "Please use it.", "Please keep it.", "Please take it.")
    labelled = "\n".join(f"{label} {choice}" for label, choice in enumerate(choices, 1))
    read = _read(f"Mondai 1 Grammar\n1 Which sentence\nis correct?\n{labelled}")

    assert _found(read) == [(1, "Which sentence is correct?", choices)]


def test_a_cloze_question_is_its_number_and_the_choices() -> None:
    text = f"問題7 次の文章を読んで、41から42の中に入る最もよいものを、1・2・3・4から一つ選びなさい。\n{LIBRARY}\n駅が近いので（41）と言い、また（42）とも言う。"

    assert _found(_read(f"{text}\n41\n{LABELLED}\n42)\n{LABELLED}")) == [
        (41, "41", CHOICES),
        (42, "42", CHOICES),
    ]


def test_a_number_without_a_stem_is_no_question_outside_a_cloze_text() -> None:
    centuries = "20世紀に建てられた館は、21世紀になって建て直された。"
    read = _read(f"{READING}\n{LIBRARY}\n{centuries}\n20\n{LABELLED}\n21 なぜか。\n{LABELLED}")
    assert [q.number for q in read.questions] == [21]
    assert dict(read.unreadable) == {"stem_not_found": 1}

    assert _found(_read(f"{VOCABULARY}\n10 ）\n{LABELLED}\n11 なぜか。\n{LABELLED}")) == [
        (11, "なぜか。", CHOICES)
    ]


def test_cloze_choices_read_one_column_after_the_other() -> None:
    text = f"問題7 次の文章を読んで、最もよいものを、1・2・3・4から一つ選びなさい。\n{LIBRARY}\n駅が近いので（41）と言い、また（42）とも言う。"
    left = "41\n1 仕事帰りに寄れる\n3 駅が近い\n42\n1 仕事帰りに寄れる\n3 駅が近い"
    right = "2 本が増える\n4 無料である\n2 本が増える\n4 無料である"

    assert _found(_read(f"{text}\n{left}\n{right}")) == [(41, "41", CHOICES), (42, "42", CHOICES)]
    # A label too few: it is open which question lacks a choice.
    assert _found(_read(f"{text}\n{left}\n{right.removeprefix('2 本が増える')}")) == []


@pytest.mark.parametrize("printed", ["", "5"])
def test_a_question_between_two_others_keeps_its_number(printed: str) -> None:
    read = _read(
        f"{VOCABULARY}\n{FULL_LINE}\n51 なぜか。\n{LABELLED}\n{printed}何が増えたか。\n{LABELLED}\n53 どれか。\n{LABELLED}"
    )

    assert _found(read)[1] == (52, "何が増えたか。", CHOICES)


def test_a_lost_number_below_a_passage_gives_no_question() -> None:
    read = _read(
        f"{SEVERAL}\n(1)\n{LIBRARY}\n46 なぜか。\n{LABELLED}\n{LIBRARY}\n何が増えたか。\n{LABELLED}\n48 どれか。\n{LABELLED}"
    )

    assert [q.number for q in read.questions] == [46, 48]
    assert dict(read.unreadable) == {"number_not_found": 1}


def test_sections_can_start_over_with_the_first_number() -> None:
    section = f"1 なぜか。\n{LABELLED}\n2 何が増えたか。\n{LABELLED}\n3 どれか。\n{LABELLED}"
    read = _read(f"{section}\n{section}")

    assert [q.number for q in read.questions] == [1, 2, 3, 1, 2, 3]


@pytest.mark.parametrize(
    "form", ["A. ", "a. ", "A: ", "a：", "[A] ", "(a) ", "a) ", "A.", "Ａ．", "【a】", "A ", "a "]
)
def test_questions_with_letters_are_not_read_as_the_choices_of_another(form: str) -> None:
    def labels(place: int) -> str:
        return form.translate({ord(letter): ord(letter) + place for letter in "AaＡ"})

    letters = "\n".join(f"{labels(place)}{choice}" for place, choice in enumerate(CHOICES))
    questions = "\n".join(f"{number}. なぜか。\n{letters}" for number in range(1, 5))

    assert _found(_read(f"10. どれか。\n{letters}\n{questions}")) == []
    # A list of the answers below the last question.
    assert _found(_read(f"10. どれか。\n{letters}\n1. b\n2. c\n3. a\n4. d")) == []


@pytest.mark.parametrize(
    "letters",
    [
        "A. near B. far C. high D. low",
        "a) near b) far c) high d) low",
        "(A) near (B) far\n(C) high (D) low",
        "A near B far C high D low",
        "A near B far C high D low?",
        "A. near B. far C. high D. low?",
        "A near B far\nC high D low",
        "A. near\nB. far\nC. high",
        "A. near B. far C. high",
    ],
)
def test_letters_on_one_line_are_not_read_as_the_text_of_another_question(letters: str) -> None:
    questions = "\n".join(f"{number}. Which?\n{letters}" for number in range(1, 5))
    paper = f"10. Which?\n{letters}\n{questions}"

    assert _found(_read(paper)) == []
    assert _found(_read(paper.replace("?\n", "? "))) == []
    # The blanks of a text have no stem.
    assert _found(_read(paper.replace(" Which?\n", " "))) == []


def test_lists_of_lettered_choices_are_not_read_as_the_choices_of_the_line_above_them() -> None:
    items = "\n".join(f"{number} A. in B. on C. at D. by" for number in range(1, 5))

    assert _found(_read(f"7 Fill the blanks.\n{items}")) == []


@pytest.mark.parametrize(
    ("stem", "choices"),
    [
        (
            "Which values are correct?",
            ("A: 10, B: 20", "A: 20, B: 10", "A: 15, B: 15", "A: 5, B: 25"),
        ),
        (
            "Which values are correct?",
            (
                "A: 1, B: 2, C: 3, D: 4",
                "A: 2, B: 1, C: 4, D: 3",
                "A: 3, B: 4, C: 1, D: 2",
                "A: 4, B: 3, C: 2, D: 1",
            ),
        ),
        (
            "A train runs from station B through junction C to station D. Where does it stop?",
            ("station B", "junction C", "station D", "station E"),
        ),
        (
            "A train leaves B before C and D open. Which station is open?",
            ("A", "B", "C", "D"),
        ),
        (
            "Compare Class A networks, Class B networks, Class C networks, and Class D addresses.",
            ("Class A", "Class B", "Class C", "Class D"),
        ),
        (
            "What follows if A equals B and C equals D in the table?",
            ("A equals B and C equals D", "a) and b) are true", "A. Smith and B. Jones", "D"),
        ),
        (
            "Which of (a) the router, (b) the switch, (c) the hub and (d) the bridge is it?",
            ("a", "b", "c", "d"),
        ),
        (
            "会話はどう続くか。",
            (
                "A：行きますか。\nB：はい。",
                "A：いつですか。\nB：明日。",
                "A：何時ですか。\nB：九時。",
                "A：雨ですね。\nB：ええ。",
            ),
        ),
    ],
)
def test_a_question_with_letters_in_its_text_is_read(stem: str, choices: tuple[str, ...]) -> None:
    labelled = "\n".join(f"{label} {choice}" for label, choice in enumerate(choices, 1))
    whole = tuple(" ".join(choice.split()) for choice in choices)

    assert _found(_read(f"7 {stem}\n{labelled}\n8 {stem}\n{labelled}")) == [
        (7, stem, whole),
        (8, stem, whole),
    ]


def test_letters_in_a_question_are_no_choices() -> None:
    stem = "次の会話を読んで答えなさい。 A：どこへ行きますか。 B：図書館です。 A：いいですね。"
    choices = ("Both (a) and (b)", "Plan A", "A、B、C の三つ", "B")
    labelled = "\n".join(f"{label} {choice}" for label, choice in enumerate(choices, 1))

    assert _found(_read(f"7 {stem}\n{labelled}")) == [(7, stem, choices)]


def test_a_question_with_five_choices_is_not_read_with_four() -> None:
    assert _found(_read(f"7 なぜか。\n{LABELLED}\n5 近くにある")) == []
    assert _found(_read("7 Which?\n1 near 2 far 3 high\n4 low 5 wide")) == []
    in_one_line = " ".join(
        f"{number} Which? 1 near 2 far 3 high 4 low 5 wide" for number in range(1, 9)
    )
    assert _found(_read(in_one_line)) == []
    assert _found(_read(re.sub(r" (?=\d)", "\n", in_one_line))) == []


@pytest.mark.parametrize(
    "behind",
    [
        "",
        " 3 m\n6 Next?\n1 a1\n2 b1\n3 c1\n4 d1",
        "\n6 Next?\n1 a1\n2 b1\n3 c1\n4 d1",
        "\n1 Next?\n1 a1\n2 b1\n3 c1\n4 d1\n5 e1",
    ],
)
def test_question_4_with_five_choices_is_not_read_with_four(behind: str) -> None:
    text = f"4 Which?\n1 near\n2 far\n3 high\n4 low\n5 wide{behind}"

    for page in (text, " ".join(text.split("\n"))):
        read = _read(page)
        assert not [q for q in read.questions if q.stem != "Next?"]


def test_question_4_above_a_damaged_question_5_is_read() -> None:
    damaged = "1 仕事帰りに寄れる\n本が増える\n駅が近い\n4 無料である"
    read = _read(f"4 どれか。\n{LABELLED}\n5 なぜか。\n{damaged}")

    assert _found(read) == [(4, "どれか。", CHOICES)]


def test_question_5_below_question_4_is_no_fifth_choice() -> None:
    choices = ("near", "far", "high", "low")
    in_one_line = "1 near 2 far 3 high 4 low"
    for stem in ("Which?", "How many of the 12 cats?", "How many of the\n12 cats?", "Do 6 of 3 fit?"):
        for printed in (in_one_line, in_one_line.replace(" ", "\n")):
            text = "\n".join(f"{number} {stem}\n{printed}" for number in (3, 4, 5, 6))
            text = re.sub(r"\n(\d)\n", r"\n\1 ", text)
            expected = [(number, " ".join(stem.split()), choices) for number in (3, 4, 5, 6)]
            assert _found(_read(text)) == expected


@pytest.mark.parametrize(
    ("stem", "separator"),
    [
        ("Which 1 of these is nearest?", " "),
        ("Which\n1 of these is nearest?", "\n"),
        ("四人のうち、\n1人の学生が休んだ。何人来たか。", "\n"),
    ],
)
@pytest.mark.parametrize("between_choices", [" ", "\n"])
def test_a_one_in_the_stem_of_question_5_is_not_a_label(
    stem: str, separator: str, between_choices: str
) -> None:
    printed = between_choices.join(("1 one", "2 two", "3 three", "4 four"))
    read = _read(f"4 どれか。\n{LABELLED}\n5 {stem}{separator}{printed}")

    assert _found(read) == [
        (4, "どれか。", CHOICES),
        (5, " ".join(stem.split()), ("one", "two", "three", "four")),
    ]
    assert not read.unreadable


def test_a_choice_starting_with_of_keeps_the_number_in_its_text() -> None:
    read = _read("7 Which phrase? 1 of route 1 2 in town 3 to work 4 by car")

    assert _found(read) == [(7, "Which phrase?", ("of route 1", "in town", "to work", "by car"))]


def test_numbers_of_four_digits_give_no_question() -> None:
    assert _found(_read(f"999 なぜか。\n{LABELLED}\n1000 どれか。\n{LABELLED}")) == []


@pytest.mark.parametrize(
    "text",
    [
        "1" * 100_000,
        " " * 100_000,
        f"{' ' * 100_000}図\n1{' ' * 100_000}図\n45 {' ' * 100_000}図",
        "（" * 100_000,
        "。 " * 50_000,
        "問題1 " * 25_000,
        "1甲2乙3丙" * 16_600,
        "1 a 2 b 3 c 4 d " * 6_200,
        "12 3 45 1 2 " * 8_300,
    ],
    ids=[
        "digits",
        "spaces",
        "indented",
        "brackets",
        "stops",
        "headings",
        "glued",
        "compact",
        "numbers",
    ],
)
@pytest.mark.parametrize("instruction", ["", f"{READING}\n"])
def test_a_page_without_line_breaks_is_read_in_time(instruction: str, text: str) -> None:
    started = perf_counter()

    _read(instruction + text)

    assert perf_counter() - started < 10
