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


def test_a_stem_that_the_model_shortened_is_refused() -> None:
    page = (
        "3. The lamp on shelf two is red, the one on shelf four is blue. Which one is blue?\n"
        "1 競争して 2 応援して 3 無視して 4 尊重して"
    )
    for sign in ("...", "…"):
        stem = f"The lamp on shelf two is red{sign} Which one is blue?"
        assert _admit(stem, source=page).rejection is AdmissionRejection.STEM_NOT_IN_SOURCE
        # Also when the page has such signs at another place, or in another question.
        assert _admit(stem, source=f"{page}\n4. Well... who knows?").rejection is (
            AdmissionRejection.STEM_NOT_IN_SOURCE
        )


def test_a_stem_made_of_a_choice_is_refused() -> None:
    # The question and its first choice stand on the page before.
    choices = ("2 庭の池に白い鳥が集まってくる点", "3 朝の光で花の色が変わって見える点", "4 風が吹くと木の葉が歌い出す点")
    page = "\n".join(choices) + "\n問題9 次の文章を読んで、後の問いに答えなさい。\n庭には古い池がある。"
    stem = "庭の池に白い鳥が集まってくる点について、正しいものはどれか。"
    assert _admit(stem, source=page, choices=choices).rejection is AdmissionRejection.STEM_NOT_IN_SOURCE
    # The same words are a question where the page prints them as one.
    assert _admit(stem, source=f"{stem}\n{page}", choices=choices).question == stem


@pytest.mark.parametrize("printed", ("...", "…", "・・・", "。。", ". . ."))
def test_a_stem_with_the_dots_of_the_page_is_whole(printed) -> None:
    page = f"3. The keeper said{printed} nothing at all. Why?\n1 競争して 2 応援して 3 無視して 4 尊重して"
    stem = "The keeper said… nothing at all. Why?"
    assert _admit(stem, source=page).question == stem


def test_a_stem_keeps_the_words_that_are_choices_by_chance() -> None:
    choices = ("(A) in", "(B) to", "(C) on", "(D) at")
    for stem in (
        "Mira went into the shed ____ noon to fetch the lantern.",
        "Mira went on to fetch the lantern ____ noon.",
    ):
        assert _admit(stem, source=f"{stem}\n{' '.join(choices)}", choices=choices).question == stem
        # Copied to the end they still go, with labels and without.
        for copied in (" ".join(choices), "in to on at"):
            admission = _admit(f"{stem} {copied}", source=f"{stem}\n{copied}", choices=choices)
            assert admission.question == stem


@pytest.mark.parametrize(
    ("stem", "choices"),
    [
        ("Compare TCP/UDP in the diagram below.", ("TCP", "UDP", "ICMP", "ARP")),
        ("Compare a red lamp, a blue lamp.", ("a red lamp", "a blue lamp", "an old lamp", "an odd lamp")),
        ("It burned for 2 hours, 3 days.", ("2 hours", "3 days", "2 weeks", "5 years")),
        ("Compare (A) red, (B) blue. A lamp then goes out.", ("red", "blue", "green", "grey")),
        ("Which of red, blue, green and grey is on top?", ("A. red", "B. blue", "C. green", "D. grey")),
        ("本文では、電車・バスについて何と言っているか。", ("1 電車", "2 バス", "3 自転車", "4 徒歩")),
        ("「話す」「聞く」の力を伸ばすために大切なことは何か。", ("1 話す", "2 聞く", "3 読む", "4 書く")),
    ],
)
def test_a_stem_that_lists_its_choices_is_whole(stem, choices) -> None:
    source = f"{stem}\n{' '.join(choices)}"
    assert _admit(stem, source=source, choices=choices).question == stem
    # With a copy of them at its end, too.
    assert _admit(f"{stem} {' '.join(choices)}", source=source, choices=choices).question == stem


@pytest.mark.parametrize("stem", ("What is the price of item 20", "What is the price of item 2", "Where is the USA"))
def test_only_the_label_of_a_choice_goes_with_it(stem) -> None:
    texts = ("red", "blue", "green", "grey")
    labels = ("(A)", "(B)", "(C)", "(D)")
    with_labels = tuple(map(" ".join, zip(labels, texts, strict=True)))
    copied = f"{stem} {' '.join(with_labels)}"
    for choices in (with_labels, texts):
        assert _admit(copied, source=copied, choices=choices).question == stem
    without_the_first = copied.replace(" (A)", "")
    if stem != "Where is the USA":
        assert _admit(without_the_first, source=copied, choices=texts).question == stem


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


_STEM = "Where does the night ferry pause?"
_DONE = "C. It skips Wednesday's job."
_OTHER = "D. It leaves at dawn."


def _cut(source: str, choices: tuple[str, ...], *, is_printed: bool = True):
    if len(choices) == 2:
        choices = ("A. It stays.", "B. It waits.", *choices)
    return _admit(
        _STEM, source=source, exam_page=False, is_printed=is_printed, choices=choices
    )


def test_a_choice_cut_inside_a_word_is_completed_from_the_page() -> None:
    page = f"{_STEM}\nC. It skips Wednesday's job.\n{_OTHER}"

    admission = _cut(page, ("C. It skips W", _OTHER))

    assert admission.rejection is None
    assert admission.choices[2:] == (_DONE, _OTHER)


def test_a_cut_choice_that_runs_over_a_line_break_is_completed() -> None:
    page = f"{_STEM}\nC. It skips\nWednesday's job.\n{_OTHER}"

    admission = _cut(page, ("C. It skips W", _OTHER))

    assert admission.rejection is None
    assert admission.choices[2:] == (_DONE, _OTHER)


def test_a_word_that_is_complete_elsewhere_on_the_page_is_kept() -> None:
    page = f"{_STEM}\nC. The car is red.\nD. A carpet is blue."
    choices = ("C. car", "D. A carpet is blue.")

    admission = _cut(page, choices)

    assert admission.rejection is None
    assert admission.choices[2:] == choices


def test_a_line_break_between_two_words_does_not_cut_the_first() -> None:
    page = f"{_STEM}\nC. one\ntwo\nD. four"

    kept = _cut(page, ("one", "four"))
    absent = _cut(page, ("onet", "four"))

    assert kept.rejection is None
    assert kept.choices[2:] == ("one", "four")
    assert absent.rejection is None
    assert absent.choices[2:] == ("onet", "four")


def test_a_japanese_or_chinese_prefix_is_not_a_cut_choice() -> None:
    page = f"{_STEM}\n朝の光が庭に落ちる。清晨的光落在院子裡。"
    choices = ("朝の", "清晨")

    admission = _cut(page, choices)

    assert admission.rejection is None
    assert admission.choices[2:] == choices


def test_a_number_that_is_a_prefix_is_not_a_cut_choice() -> None:
    page = f"{_STEM}\nA. 10\nB. 25"
    choices = ("A. 1", "B. 25")

    admission = _cut(page, choices)

    assert admission.rejection is None
    assert admission.choices[2:] == choices


def test_a_recording_segment_is_not_checked_for_a_cut_choice() -> None:
    page = f"{_STEM}\nC. It skips Wednesday's job.\n{_OTHER}"
    choices = ("C. It skips W", _OTHER)

    admission = _cut(page, choices, is_printed=False)

    assert admission.rejection is None
    assert admission.choices[2:] == choices


def test_an_ordinary_question_is_unchanged() -> None:
    page = f"{_STEM}\nC. the east lane\nD. the west lane"
    choices = ("C. the east lane", "D. the west lane")

    admission = _cut(page, choices)

    assert admission.rejection is None
    assert admission.question == _STEM
    assert admission.choices[2:] == choices


def _four(third: str, last: str = "It turns back.") -> tuple[str, ...]:
    return ("It stays.", "It waits.", third, last)


_ABOVE = f"{_STEM}\nA. It stays.\nB. It waits.\n"


@pytest.mark.parametrize(
    ("printed", "cut", "whole"),
    [
        ("C. It meets a crew B at 5.2 km.\nD. It turns back.", "It meets a cr", "It meets a crew B at 5.2 km."),
        ("C. It takes 4. Dover\nroads.\nD. It turns back.", "C. It ta", "C. It takes 4. Dover roads."),
        ("(c) painted (d) It turns back.", "(c) pain", "(c) painted"),
        ("3) quiet harbour 4) It turns back.", "quiet harb", "quiet harbour"),
        ("C. A large dog\nD. It turns back.", "A large do", "A large dog"),
        ("C. Élan vital\nD. It turns back.", "Élan vi", "Élan vital"),
        ("C. It skips Wednesday.\nLater it skips Wednesday too.\nD. No.", "It skips W", None),
        ("C. It skips Wednes-\nday's job.\nD. It turns back.", "It skips Wednes", None),
        ("C. It skips Wednesday " + "and waits " * 20 + "\nD. No.", "It skips W", None),
        ("C. It skips Wednesday\nand nothing more", "It skips W", None),
        ("C. It skips Wednesday.\nD It turns back.\n\n2. Which fare?\nD. Two.", "It skips W", None),
        ("C. It skips Wednesday.\nD It turns back.\n2. Which fare?\nD. Two.", "It skips W", None),
        ("C. Ask Ms. D. Winterfield.\nD. It turns back.", "Ask Ms. D. Winter", "Ask Ms. D. Winterfield."),
        ("C. Ask Winterfield, not D. Marsh.\nD. It turns back.", "Ask Winter", None),
        ("C. under-\nstood\nD. It turns back.", "under", None),
    ],
)
def test_a_cut_choice_ends_where_the_next_label_stands(
    printed: str, cut: str, whole: str | None
) -> None:
    admission = _cut(_ABOVE + printed, _four(cut))

    assert admission.choices == (_four(whole) if whole else ())
    assert (admission.rejection is AdmissionRejection.CHOICE_CUT_SHORT) is (whole is None)


@pytest.mark.parametrize(
    ("after", "is_certain"),
    [
        ("", True),
        ("\n12. What next?", True),
        ("\n\nSection two", True),
        ("\nAnswer: D", False),
        ("\n14", False),
        ("\nor a little later.", False),
    ],
)
def test_the_last_choice_ends_with_its_line_or_there_is_no_question(
    after: str, is_certain: bool
) -> None:
    page = f"{_ABOVE}C. It turns back.\nD. It leaves at dawn.{after}"

    admission = _cut(page, ("It stays.", "It waits.", "It turns back.", "It leaves at da"))

    assert admission.choices[3:] == (("It leaves at dawn.",) if is_certain else ())


@pytest.mark.parametrize(
    "page",
    [
        # The words stand on the page, but not as this choice.
        "HTTPS protects the page, and TLS is a part of it.",
        "1. carpentry\n2. HTTPS\n3. masonry",
        "A It is HTTPS\nB It is not",
    ],
)
def test_a_choice_that_is_not_printed_as_one_is_left_alone(page: str) -> None:
    choices = ("A. HTTP", "B. car", "C. TLS", "D. SSH")

    admission = _cut(f"{_STEM}\n{page}", choices)

    assert admission.choices == choices


def test_a_choice_that_ends_with_a_hyphen_is_whole() -> None:
    choices = ("A. anti", "B. sub", "C. post", "D. pre")

    admission = _cut(f"{_STEM}\nA. anti-\nB. sub-\nC. post-\nD. pre-\nAnswer: D", choices)

    assert admission.choices == choices


def test_choices_that_would_become_equal_are_refused() -> None:
    page = f"{_ABOVE}C. It skips Wednesday.\nD. It turns back."

    admission = _cut(page, ("It stays.", "It skips Wednesday.", "It skips Wed", "It turns back."))

    assert admission.rejection is AdmissionRejection.CHOICE_CUT_SHORT
