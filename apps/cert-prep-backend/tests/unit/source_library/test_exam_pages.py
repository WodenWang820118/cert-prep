"""What the printing of a page adds, and what belongs to the text."""

from __future__ import annotations

from cert_prep_backend.source_library.domain.exam_pages import ExamPage, page_runs, printed_lines


def _pages(*texts: str) -> list[ExamPage]:
    return [ExamPage(number, number - 1, text) for number, text in enumerate(texts, 1)]


def _texts(*texts: str) -> list[list[str]]:
    lines = printed_lines(_pages(*texts))
    return [[line.text for line in page_lines] for page_lines in lines.values()]


def test_a_repeated_head_stays_only_where_it_first_appears() -> None:
    assert _texts("25-1-I-読-9\n甲の文。", "25-1-Ⅰ-読-10\n乙の文。", "25-1-I-読-11\n丙の文。") == [
        ["25-1-I-読-9", "甲の文。"],
        ["乙の文。"],
        ["丙の文。"],
    ]


def test_two_groups_with_the_same_instruction_keep_it() -> None:
    first, second = "問題8次の文章を読んで選びなさい。", "問題9次の文章を読んで選びなさい。"
    assert _texts(f"{first}\n甲の文。", f"{second}\n乙の文。") == [
        [first, "甲の文。"],
        [second, "乙の文。"],
    ]


def test_page_numbers_that_run_with_the_pages_or_stand_between_dashes_are_no_text() -> None:
    assert _texts("甲の文。\n13", "乙の文。\n14") == [["甲の文。"], ["乙の文。"]]
    assert _texts("甲の文。\n—27—") == [["甲の文。"]]
    assert _texts("甲の文。\n27\n—") == [["甲の文。"]]
    # A dash before it alone can be a minus sign.
    assert _texts("甲の文。\n-27") == [["甲の文。", "-27"]]
    assert _texts("甲の文。\n-13", "乙の文。\n-14") == [["甲の文。"], ["乙の文。"]]
    # One page alone does not say what its last number is.
    assert _texts("甲の文。\n13") == [["甲の文。", "13"]]


def test_the_same_question_or_choice_on_top_of_two_pages_is_no_head() -> None:
    for first, below in (
        ("1 Select the correct option", "1 near"),
        ("1. Select the correct option.", "Choose with care."),
        ("4 No change is needed", "5 What did they say?"),
        ("2 No change is needed", "3 near"),
        ("1 Select the correct option", "from the list below\n1 near"),
        ("1 Select the correct option", "\n1 near"),
    ):
        page = [first, *below.split("\n")]
        assert _texts("\n".join(page), "\n".join(page)) == [page, page]
    for text in ("乙の文。", "乙の文。\n46 なぜか。\n1 near"):
        head = "読解問題用紙"
        assert _texts(f"12 {head}\n甲の文。", f"13 {head}\n{text}")[1] == text.split("\n")


def test_a_head_with_the_number_of_its_page_goes_above_the_end_of_a_question() -> None:
    first, second = "7 なぜ", "建てたのか。\n1 near"
    assert _texts(f"12 読解問題用紙\n甲の文。\n{first}", f"13 読解問題用紙\n{second}")[1] == second.split("\n")


def test_two_time_chunks_keep_their_own_lines() -> None:
    chunks = [ExamPage(None, 0, "甲"), ExamPage(None, 1, "乙")]
    assert [[line.text for line in lines] for lines in printed_lines(chunks).values()] == [["甲"], ["乙"]]
    assert [len(run) for run in page_runs(chunks)] == [1, 1]


def test_a_label_at_the_edge_of_several_pages_is_no_text() -> None:
    pages = [f"{text}\n読解\n次の文。" for text in ("一つ目。", "二つ目。", "三つ目。")]
    assert _texts(*pages) == [["一つ目。", "次の文。"], ["二つ目。", "次の文。"], ["三つ目。", "次の文。"]]
    assert _texts("一\n平日\n九時から。", "二\n平日\n十時から。") == [
        ["一", "平日", "九時から。"],
        ["二", "平日", "十時から。"],
    ]


def test_readings_between_blank_lines_go_and_other_blank_lines_stay() -> None:
    assert _texts("港の灯台を見に行\n\nみなと\nとうだい\n\nった。\n\n\n次の段。\n\nつぎ\nだん") == [
        ["港の灯台を見に行", "った。", "", "次の段。"]
    ]
    assert _texts("はい。\nそうです\n。") == [["はい。", "そうです", "。"]]


def test_a_missing_page_separates_the_pages_before_and_after_it() -> None:
    pages = [ExamPage(4, 3, ""), ExamPage(1, 0, ""), ExamPage(2, 1, "")]
    assert [[page.page_number for page in run] for run in page_runs(pages)] == [[1, 2], [4]]
