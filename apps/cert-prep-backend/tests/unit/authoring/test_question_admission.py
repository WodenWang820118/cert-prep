"""Admission rules for extracted questions, one test per rule and per reason.

Exam text below is invented; it only mimics the OCR shapes the rules handle.
"""

import pytest

from cert_prep_backend.authoring.domain.question_admission import (
    AdmissionRejection,
    ExtractedQuestion,
    MIN_STEM_GROUNDING,
    admit_extracted_question,
    is_printed_listening_page,
)

_PAGE = (
    "問題3 ＿＿の言葉に意味が最も近いものを、1・2・3・4から一つ選びなさい。\n"
    "14 あの兄弟はいつもお互いに張り合っている。\n"
    "1 競争して 2 応援して 3 無視して 4 尊重して"
)
_CHOICES = ("1 競争して", "2 応援して", "3 無視して", "4 尊重して")


def _admit(
    question: str,
    *,
    source: str = _PAGE,
    exam_page: bool = True,
    is_printed: bool = True,
    choices=_CHOICES,
):
    return admit_extracted_question(
        ExtractedQuestion(
            question=question,
            choices=choices,
            source_text=source,
            is_printed=is_printed,
            exam_page=exam_page,
        )
    )


def test_a_quoted_stem_is_admitted_unchanged() -> None:
    admission = _admit("あの兄弟はいつもお互いに張り合っている。")

    assert admission.rejection is None
    assert admission.question == "あの兄弟はいつもお互いに張り合っている。"


@pytest.mark.parametrize(
    ("question", "source", "reason"),
    [
        ("1 競争して 2 応援して 3 無視して 4 尊重して", _PAGE, AdmissionRejection.CHOICES_ONLY),
        ("＿＿の言葉に意味が最も近いものを、1・2・3・4から一つ選びなさい。", _PAGE,
         AdmissionRejection.SECTION_INSTRUCTION),
        ("次の文章を読んで、後の問いに答えとして最もよいものを選びなさい。", _PAGE,
         AdmissionRejection.SECTION_INSTRUCTION),
        ("競争して、", _PAGE, AdmissionRejection.STEM_IS_A_CHOICE),
        ("文中提到兄弟的關係。這是什麼意思？", _PAGE, AdmissionRejection.STEM_NOT_IN_SOURCE),
        ("問題1", "第三部分 聴解\n問題1\n1 会場を探す 2 料金を考える",
         AdmissionRejection.LISTENING_PAGE),
        ("問題1", "問題用紙に何も印刷されていません。まず話を聞いてください。",
         AdmissionRejection.LISTENING_PAGE),
    ],
)
def test_each_rule_names_its_rejection(question, source, reason) -> None:
    admission = _admit(question, source=source)

    assert admission.rejection is not None
    assert admission.rejection is reason
    assert admission.question is None


def test_a_quoted_request_is_not_a_section_instruction() -> None:
    source = "問題7\n15 「正しい答えを選んでください」と誰が言ったか。\n1 先生 2 生徒 3 親 4 友人"

    admission = _admit(
        "「正しい答えを選んでください」と誰が言ったか。",
        source=source,
        choices=("1 先生", "2 生徒", "3 親", "4 友人"),
    )

    assert admission.rejection is None


def test_grounding_applies_only_to_exam_pages() -> None:
    admission = _admit("この教材の要点はどれか。", source="会議の議事録です。", exam_page=False)

    assert admission.rejection is None


def test_the_choices_of_an_exam_question_are_printed_on_its_page() -> None:
    stem = "あの兄弟はいつもお互いに張り合っている。"
    invented = ("仲が良い", "仲が悪い", "よく似ている", "年が近い")

    assert _admit(stem, choices=invented).rejection is AdmissionRejection.CHOICES_NOT_IN_SOURCE
    assert _admit(stem, choices=invented, exam_page=False).rejection is None
    # Labels, spaces and one corrected character make no difference.
    printed = ("A. 競争 して", "(B) 応援して", "無視して", "尊敬して")
    assert _admit(stem, choices=printed).rejection is None


def test_a_choice_is_printed_in_other_letters_or_with_one_misread_character() -> None:
    stem = "Where does the old mill stand?"
    page = f"7. {stem}\n(A) By the river\n(B) On a hi11\n(C) In town\n(D) At sea"

    def rejection(*choices: str):
        return _admit(stem, source=page, choices=choices).rejection

    assert rejection("by the river", "ON A HILL", "in town", "at sea") is None
    # One character is read wrong, was lost, or is too many.
    assert rejection("by the rivet", "in  twn", "in a ship", "At sea") is None
    assert rejection("by the riiver", "xy the river", "By the river", "in a ship") is None
    # A word more is no misread character, and a short word with another letter is another word.
    refused = AdmissionRejection.CHOICES_NOT_IN_SOURCE
    assert rejection("near the river", "on the hill", "in the town", "at sea") is refused
    assert rejection("sec", "sun", "tow", "at sea") is refused
    # Another number is another answer, not a misread one.
    years = _admit(stem, source=f"{stem} It was built in 1993.", choices=("1991", "1992", "1994"))
    assert years.rejection is refused


def test_the_rules_for_printed_pages_leave_a_recording_alone() -> None:
    said = "聴解の問題1。3番\n女の人は何をしますか。"

    printed = _admit("女の人は何をしますか。", source=said, exam_page=False)
    heard = _admit("女の人は何をしますか。", source=said, exam_page=False, is_printed=False)

    assert printed.rejection is AdmissionRejection.LISTENING_PAGE
    assert heard.rejection is None


def test_a_listening_page_is_known_by_the_number_of_its_question() -> None:
    choices = "1 会場を探す\n2 料金を考える\n3 案内を送る\n4 日を決める"

    assert is_printed_listening_page(f"3 番\n{choices}")
    assert is_printed_listening_page(f"冊子の頭\n１２番\n{choices}")
    assert is_printed_listening_page(f"冊子の頭\n5\n番\n{choices}")
    assert not is_printed_listening_page(f"7 3番の窓口で何をするか。\n{choices}")


def test_the_listening_rule_runs_before_cleanup() -> None:
    # A listening page is rejected as such even when its stem is made only of choices.
    admission = _admit(
        "1 競争して 2 応援して 3 無視して",
        source="第三部分 聴解\n1 競争して 2 応援して 3 無視して",
    )

    assert admission.rejection is AdmissionRejection.LISTENING_PAGE


def test_the_grounding_threshold_is_a_majority_of_the_stem() -> None:
    assert 0.5 < MIN_STEM_GROUNDING < 1.0
