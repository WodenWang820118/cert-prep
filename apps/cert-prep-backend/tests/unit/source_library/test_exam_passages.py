"""The passages of invented booklet pages, in the ways exam papers print them."""

from __future__ import annotations

from time import perf_counter

import pytest

from cert_prep_backend.source_library.domain.exam_pages import ExamPage
from cert_prep_backend.source_library.domain.exam_passages import (
    MAX_PASSAGE_CHARS,
    ExamPassages,
    PassageMissing,
    read_exam_passages,
)

LIBRARY = (
    "駅前の図書館は、来月から夜九時まで開くことになった。\n"
    "これまでは仕事帰りに寄れないという声が多かったためである。\n"
    "職員の数は変わらないが、自動の貸出機が二台増える予定だ。"
)
MUSEUM = (
    "港の美術館では、週末に子ども向けの教室を開いている。\n"
    "絵を習うのではなく、好きな一枚の前で話をするだけである。\n"
    "それでも通ううちに、絵の見方が少しずつ変わってくるという。"
)
ONE_PASSAGE = "問題10 次の文章を読んで、後の問いに対する答えとして最もよいものを、1・2・3・4から一つ選びなさい。"
SEVERAL = "問題8 次の(1)から(3)の文章を読んで、後の問いに対する答えとして最もよいものを、1・2・3・4から一つ選びなさい。"


def _question(number: int, stem: str = "筆者の考えに合うのはどれか。") -> str:
    return f"{number} {stem}\n1 仕事帰りに寄れる\n2 本が増える\n3 駅が近い\n4 無料である"


def _read(*pages: str) -> ExamPassages:
    return read_exam_passages(
        [ExamPage(page_number, page_number - 1, text) for page_number, text in enumerate(pages, 1)]
    )


def _passages(read: ExamPassages) -> dict[int, str | None]:
    return {q.question_number: q.passage and q.passage.text for q in read.questions}


def test_one_passage_belongs_to_all_questions_of_its_group() -> None:
    read = _read(f"{ONE_PASSAGE}\n{LIBRARY}\n{_question(52)}\n{_question(53)}")

    assert _passages(read) == {52: LIBRARY, 53: LIBRARY}
    assert {q.group_key for q in read.questions} == {"page-1:group-10"}
    assert {q.instruction for q in read.questions} == {ONE_PASSAGE}


def test_each_short_passage_belongs_to_its_own_question() -> None:
    read = _read(
        f"{SEVERAL}\n(1)\n{LIBRARY}\n{_question(46)}\n(2)\n{MUSEUM}\n{_question(47)}\n{_question(48)}"
    )

    assert _passages(read) == {46: LIBRARY, 47: MUSEUM, 48: MUSEUM}
    assert [q.group_key for q in read.questions] == [
        "page-1:group-8:passage-1",
        "page-1:group-8:passage-2",
        "page-1:group-8:passage-2",
    ]


def test_a_marker_can_stand_before_the_text_on_its_line() -> None:
    read = _read(f"{SEVERAL}\n(1)\n{LIBRARY}\n{_question(46)}\n(2){MUSEUM}\n{_question(47)}")

    assert _passages(read) == {46: LIBRARY, 47: MUSEUM}


def test_a_list_in_a_passage_is_no_marker() -> None:
    text = f"{LIBRARY}\n(1)本を借りる人\n(2)席で読む人\n{MUSEUM}"
    read = _read(f"{SEVERAL}\n(1)\n{text}\n{_question(46)}\n(2)\n{MUSEUM}\n{_question(47)}")

    assert _passages(read) == {46: text, 47: MUSEUM}


@pytest.mark.parametrize("item", ["(1) 本を借りる人", "(2)席で読む人"])
def test_a_list_in_a_passage_whose_marker_was_lost_is_no_marker(item: str) -> None:
    text = f"{LIBRARY}\n{item}\n{MUSEUM}"
    read = _read(f"{SEVERAL}\n{text}\n{_question(46)}\n(2)\n{MUSEUM}\n{_question(47)}")

    assert _passages(read) == {46: text, 47: MUSEUM}


@pytest.mark.parametrize("marker", ["(1)\n", ""])
@pytest.mark.parametrize("number", ["(1)", "(2)", "（２）"])
def test_a_number_alone_on_a_line_of_a_passage_can_be_a_marker_so_there_is_none(
    marker: str, number: str
) -> None:
    text = f"{LIBRARY}\n{number}\n{MUSEUM}"
    read = _read(f"{SEVERAL}\n{marker}{text}\n{_question(46)}\n(2)\n{MUSEUM}\n{_question(47)}")

    assert _passages(read) == {46: None, 47: MUSEUM}
    assert read.missing_counts() == {"boundary_lost": 1}


def test_a_marker_below_a_question_without_a_number_still_counts() -> None:
    damaged = "筆者の考えはどれか。\n1 仕事帰りに寄れる\n2 本が増える\n駅が近い\n4 無料である"
    page = f"{SEVERAL}\n\n(1)\n{LIBRARY}\n{damaged}\n(2)\n{MUSEUM}\n{_question(47)}"

    assert _passages(_read(page)) == {47: MUSEUM}
    # With text behind it the marker can be a list item, so the text of both passages is none.
    cloze = f"問題7 次の文章を読んで、一つ選びなさい。\n{LIBRARY}\n{_question(45)}"
    uncertain = _read(cloze, page.replace("(2)\n", "(2)"))
    assert _passages(uncertain) == {45: LIBRARY, 47: None}
    assert uncertain.missing_counts() == {"boundary_lost": 1}


@pytest.mark.parametrize("marker", ["（{}）\n", "（{}）", "（{}） "])
def test_a_marker_in_full_width_is_no_text(marker: str) -> None:
    one, two = marker.format("１"), marker.format("２")
    read = _read(
        f"{SEVERAL.translate(str.maketrans('13()', '１３（）'))}\n"
        f"{one}{LIBRARY}\n{_question(46)}\n{two}{MUSEUM}\n{_question(47)}"
    )

    assert _passages(read) == {46: LIBRARY, 47: MUSEUM}


def test_a_passage_on_the_pages_before_its_questions_is_joined_without_the_print_around_it() -> None:
    head = "言語知識（文法）読解"
    read = _read(
        f"{head}\n{ONE_PASSAGE}\n{LIBRARY}\n13",
        f"{head}\n{MUSEUM}\n14",
        f"{head}\n{_question(52)}\n{_question(53)}\n15",
        f"{head}\n問題11 次の言葉の使い方として最もよいものを、一つ選びなさい。\n{_question(54)}\n16",
    )

    assert _passages(read) == {52: f"{LIBRARY}\n{MUSEUM}", 53: f"{LIBRARY}\n{MUSEUM}"}
    assert [q.passage.pages for q in read.questions if q.passage] == [frozenset({1, 2})] * 2


def test_notes_belong_to_the_passage() -> None:
    noted = f"{LIBRARY}\n(注1)貸出機:本を借りる機械\n(注2)職員:働く人"
    read = _read(f"{ONE_PASSAGE}\n{noted}\n{_question(52)}")

    assert _passages(read) == {52: noted}


def test_two_compared_texts_are_one_passage() -> None:
    compared = f"A\n{LIBRARY}\nB\n{MUSEUM}"
    read = _read(
        "問題11 次のAとBの意見文を読んで、後の問いに対する答えとして最もよいものを一つ選びなさい。\n"
        f"{compared}\n{_question(60)}\n{_question(61)}"
    )

    assert _passages(read) == {60: compared, 61: compared}


NOTICE = (
    "問題13 右のページは、図書館の案内である。下の問いに対する答えとして最もよいものを、"
    "1・2・3・4から一つ選びなさい。"
)


def test_a_notice_on_the_page_after_its_questions_is_their_passage() -> None:
    notice = "図書館の利用案内\n1. 開館時間 9:00~21:00\n2. 貸出し 五冊まで\n3. 休館日 毎週月曜日\n4. 登録 身分証が必要です\n電話 012-345-678 までお問い合わせください。平日のみ受け付けます。"
    read = _read(f"{NOTICE}\n{_question(65)}\n{_question(66)}", notice, "聴解\n問題1 絵を見て選んでください。")

    assert _passages(read) == {65: notice, 66: notice}


def test_a_notice_can_begin_below_the_last_choice_or_stand_before_the_questions() -> None:
    below = _read(f"{NOTICE}\n{_question(65)}\n{MUSEUM}\n受付は二階です。\n土日も開きます。")
    before = _read(f"{NOTICE}\n{MUSEUM}\n{_question(65)}")

    assert _passages(below) == {65: f"{MUSEUM}\n受付は二階です。\n土日も開きます。"}
    assert _passages(before) == {65: MUSEUM}


def test_the_numbers_of_the_blanks_in_a_cloze_passage_are_no_questions() -> None:
    passage = (
        "朝の散歩を始めて一年になる。はじめは眠くて仕方がなかったが、\n"
        "41 、今では休むと落ち着かない。犬も同じらしく、時間になると\n"
        "42 玄関で待っている。続けるこつは、無理をしないことだと思う。"
    )
    choices = "41\n1 それでも\n3 それなら\n42\n1 必ず\n2 決して\n3 まさか\n4 たとえ"
    read = _read(
        "問題7 次の文章を読んで、41から42の中に入る最もよいものを一つ選びなさい。", passage, choices
    )

    assert _passages(read) == {41: passage, 42: passage}


def test_a_line_of_the_passage_that_starts_with_a_number_is_no_question() -> None:
    long_ago = f"{LIBRARY}\n50年前の利用者は今の半分だったという。\n{MUSEUM}"
    tens = f"{LIBRARY}\n60人が通い、\n30分ほど本を読む。\n{MUSEUM}"

    assert _passages(_read(f"{ONE_PASSAGE}\n{long_ago}\n{_question(52)}")) == {52: long_ago}
    assert _passages(_read(f"{ONE_PASSAGE}\n{long_ago}\n{_question(52)}\n{_question(53)}")) == {
        52: long_ago,
        53: long_ago,
    }
    assert _passages(_read(f"{ONE_PASSAGE}\n{tens}\n{_question(52)}")) == {52: tens}


def test_a_question_whose_first_choice_lost_its_number_still_ends_the_passage() -> None:
    damaged = "52\n筆者の考えはどれか。\n仕事帰りに寄れる\n2本が増える\n3駅が近い\n4無料である"
    read = _read(f"{ONE_PASSAGE}\n{LIBRARY}\n{damaged}\n{_question(53)}")

    assert _passages(read) == {52: LIBRARY, 53: LIBRARY}


@pytest.mark.parametrize("heading", ["問題」次の", "問題次の", "問題\n次の", "間題11次の", "問題Ⅰ次の"])
def test_an_instruction_with_a_damaged_number_still_starts_a_group(heading: str) -> None:
    read = _read(
        f"{ONE_PASSAGE}\n{LIBRARY}\n{_question(52)}\n"
        f"{heading}文章を読んで、答えとして最もよいものを一つ選びなさい。\n{MUSEUM}\n{_question(53)}"
    )

    assert _passages(read) == {52: LIBRARY, 53: MUSEUM}


def test_a_sentence_that_starts_with_the_word_for_question_is_no_instruction() -> None:
    text = f"{LIBRARY}\n問題の多くは、人手が足りないことである。\n問題2つは解けた。"
    read = _read(f"{ONE_PASSAGE}\n{text}\n{_question(52)}")

    assert _passages(read) == {52: text}


@pytest.mark.parametrize("line", ["問題。", "問題、次の世代の人も同じである。"])
def test_a_wrapped_line_with_the_word_for_question_is_no_instruction(line: str) -> None:
    text = f"{LIBRARY}\n残るのは人手という\n{line}\n{MUSEUM}"

    assert _passages(_read(f"{ONE_PASSAGE}\n{text}\n{_question(52)}")) == {52: text}


@pytest.mark.parametrize("between", ["", "（　）"])
def test_after_a_lost_marker_or_instruction_there_is_no_passage(between: str) -> None:
    several = _read(
        f"{SEVERAL}\n(1)\n{LIBRARY}\n{_question(46)}\n{between}\n{MUSEUM}\n{MUSEUM}\n{_question(47)}\n"
        f"(3)\n{LIBRARY}\n{_question(48)}"
    )
    one = _read(f"{ONE_PASSAGE}\n{LIBRARY}\n{_question(52)}\n{between}\n{MUSEUM}\n{MUSEUM}\n{_question(53)}")

    assert _passages(several) == {46: LIBRARY, 47: None, 48: LIBRARY}
    assert _passages(one) == {52: LIBRARY, 53: None}
    assert several.missing_counts() == one.missing_counts() == {"boundary_lost": 1}
    # It has not the key of the passage above, whose correction must not reach it.
    assert several.questions[1].group_key == "page-1:group-8"


def test_the_text_of_a_question_without_a_number_does_not_count_as_a_passage() -> None:
    unnumbered = _question(0).removeprefix("0 ")
    read = _read(
        f"{SEVERAL}\n(1)\n{LIBRARY}\n{_question(46)}\n(2)\n{MUSEUM}\n{unnumbered}\n{_question(48)}"
    )

    assert _passages(read) == {46: LIBRARY, 48: None}


def test_a_missing_page_ends_every_group() -> None:
    read = read_exam_passages(
        [
            ExamPage(1, 0, f"{ONE_PASSAGE}\n{LIBRARY}"),
            ExamPage(3, 1, f"{_question(52)}\n{_question(53)}"),
        ]
    )

    assert read.questions == ()


def test_too_little_and_too_much_text_are_no_passage() -> None:
    little = _read(f"{SEVERAL}\n(1)\n(中略)\n{_question(46)}")
    much = _read(f"{ONE_PASSAGE}\n{LIBRARY * (MAX_PASSAGE_CHARS // len(LIBRARY) + 1)}\n{_question(52)}")

    assert [q.missing for q in little.questions] == [PassageMissing.TEXT_MISSING]
    assert [q.missing for q in much.questions] == [PassageMissing.TOO_LONG]


def test_a_vocabulary_group_and_the_listening_part_have_no_passages() -> None:
    read = _read(
        f"問題1 ＿の言葉の読み方として最もよいものを一つ選びなさい。\n{_question(5)}\n{_question(6)}",
        "問題2 この問題では、まず質問を聞いて、問題用紙を読んでください。\n" + _question(1),
    )

    assert read.questions == ()


def test_two_groups_of_a_page_without_a_number_have_their_own_keys() -> None:
    page = "\n".join(
        f"問題」次の文章を読んで、最もよいものを一つ選びなさい。\n{passage}\n{_question(number)}"
        for number, passage in ((52, LIBRARY), (53, MUSEUM))
    )

    assert [(q.group_key, q.passage and q.passage.text) for q in _read(page).questions] == [
        ("page-1:group-unnumbered", LIBRARY),
        ("page-1:group-unnumbered-2", MUSEUM),
    ]


@pytest.mark.parametrize(
    "text", ["港の美術館で", "1", "１", " ", "　", "choose ", "問題", "(1 ", "1 から "]
)
def test_a_very_long_line_is_read_quickly(text: str) -> None:
    line = (text * 100_000)[:100_000]
    pages = [
        line,
        f"問題10 次の文章を読んで{line}",
        f"{ONE_PASSAGE}\n{line}端\n1{line}端\n{_question(52)}",
    ]

    started = perf_counter()
    for page in pages:
        _read(page)
    _read(*pages)

    # It takes well under a second, and minutes with a pattern that starts over at every character.
    assert perf_counter() - started < 10


def test_questions_that_start_over_in_each_group_are_found() -> None:
    read = _read(
        f"{ONE_PASSAGE}\n{LIBRARY}\n{_question(1)}\n{_question(2)}\n"
        f"問題11 次の文章を読んで、最もよいものを一つ選びなさい。\n{MUSEUM}\n{_question(1)}\n{_question(2)}"
    )

    assert [(q.question_number, q.passage and q.passage.text) for q in read.questions] == [
        (1, LIBRARY),
        (2, LIBRARY),
        (1, MUSEUM),
        (2, MUSEUM),
    ]
