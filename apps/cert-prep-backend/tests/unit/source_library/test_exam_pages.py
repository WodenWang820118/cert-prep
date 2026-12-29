"""What the printing of a page adds, and what belongs to the text."""

from __future__ import annotations

from cert_prep_backend.source_library.domain.exam_pages import ExamPage, page_runs, printed_lines


def _pages(*texts: str) -> list[ExamPage]:
    return [ExamPage(number, number - 1, text) for number, text in enumerate(texts, 1)]


def _texts(*texts: str) -> list[list[str]]:
    lines = printed_lines(_pages(*texts))
    return [[line.text for line in lines[page]] for page in sorted(lines)]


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
    # One page alone does not say what its last number is.
    assert _texts("甲の文。\n13") == [["甲の文。", "13"]]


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
