"""Questions of invented reading pages get the passage that the source prints."""

from __future__ import annotations

from dataclasses import replace
import json

import pytest

from cert_prep_backend.authoring.domain.deterministic_parser import extract_jlpt_question_blocks
from cert_prep_backend.authoring.domain.models import (
    QuestionGenerationStrategy,
    QuestionSuggestion,
    SourceChunk,
)
from cert_prep_backend.authoring.domain.exam_chunks import chunks_with_exam_content
from cert_prep_backend.authoring.domain.question_passages import (
    is_already_read,
    with_passage,
)
from cert_prep_backend.authoring.infrastructure.question_writing import (
    ProviderQuestionWriting,
)
from cert_prep_backend.authoring.infrastructure.reasoning_parser import admit_reasoning_item
from cert_prep_backend.source_library.domain.exam_content import QuestionItemKind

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
VOCABULARY = "問題6 次の言葉に近いものを、1・2・3・4から一つ選びなさい。"
INSTRUCTION = (
    "問題8 次の(1)から(2)の文章を読んで、答えとして最もよいものを、1・2・3・4から一つ選びなさい。"
)
CHOICES = "1 仕事帰りに寄れる\n2 本が増える\n3 駅が近い\n4 無料である"
PAGE = (
    f"{INSTRUCTION}\n(1)\n{LIBRARY}\n46 図書館が夜も開くのはなぜか。\n{CHOICES}\n"
    f"(2)\n{MUSEUM}\n47 美術館の教室について正しいのはどれか。\n{CHOICES}"
)


def _chunks(*pages: str) -> list[SourceChunk]:
    return chunks_with_exam_content(
        [
            SourceChunk(
                id=f"page-{number}",
                page_number=number,
                text=text,
                chunk_index=number - 1,
                source_id="booklet",
            )
            for number, text in enumerate(pages, 1)
        ]
    )


def _written(question: str, number: str | None = None, **fields) -> QuestionSuggestion:
    """A question as a model writes it, without a word about its passage."""

    return replace(
        QuestionSuggestion(
            chunk_id="page-1",
            question=question,
            choices=["1 仕事帰りに寄れる", "4 無料である"],
            answer="1 仕事帰りに寄れる",
            answer_key_source="ai_inferred",
            rationale="",
            citation_page=1,
            source_excerpt=question,
            source_question_number=number,
        ),
        **fields,
    )


def test_parsed_questions_have_their_passage_and_the_instruction_apart() -> None:
    first, second = extract_jlpt_question_blocks(_chunks(PAGE), 10)

    assert (first.passage, second.passage) == (LIBRARY, MUSEUM)
    assert first.group_prompt == second.group_prompt == INSTRUCTION
    assert first.group_key != second.group_key
    assert first.item_kind is QuestionItemKind.GROUPED_QUESTION
    assert first.to_serialized()["passage"] == LIBRARY


def test_the_last_choice_and_the_excerpt_end_where_the_next_passage_begins() -> None:
    first, _ = extract_jlpt_question_blocks(_chunks(PAGE), 10)

    assert first.choices == tuple(CHOICES.split("\n"))
    assert first.source_excerpt == f"46 図書館が夜も開くのはなぜか。\n{CHOICES}"


@pytest.mark.parametrize("last", ["4無料である", "４無料である", "無料である", "4 無料である"])
def test_the_last_choice_ends_there_however_its_number_is_written(last: str) -> None:
    written = _written(
        "図書館が夜も開くのはなぜか。",
        "46",
        choices=("1仕事帰りに寄れる", f"{last}\n(2)\n{MUSEUM}"),
    )

    assert with_passage(written, _chunks(PAGE)[0]).choices[-1] == last


def test_a_last_choice_with_nothing_but_the_next_passage_stays() -> None:
    choices = ("1 仕事帰りに寄れる", f"4\n(2)\n{MUSEUM}")
    written = _written("図書館が夜も開くのはなぜか。", "46", choices=choices)

    assert with_passage(written, _chunks(PAGE)[0]).choices == choices


def test_the_last_choice_of_a_page_ends_before_the_page_number() -> None:
    questions = extract_jlpt_question_blocks(
        _chunks(
            f"{INSTRUCTION}\n(1)\n{LIBRARY}\n-12-",
            f"46 図書館が夜も開くのはなぜか。\n{CHOICES}\n-13-",
        ),
        10,
    )

    assert [question.choices[-1] for question in questions] == ["4 無料である"]


def test_a_last_choice_with_the_digits_of_the_page_number_is_whole() -> None:
    pages = (
        f"{INSTRUCTION}\n(1)\n{LIBRARY}\n12",
        "46 図書館ができたのは何年か。\n1 2010\n2 2011\n3 2012\n4 2013\n13",
    )
    (question,) = extract_jlpt_question_blocks(_chunks(*pages), 10)
    assert (question.passage, question.choices[-1]) == (LIBRARY, "4 2013")

    choices = ("1 2010", "2 2011", "3 2012", "4 2013")
    written = _written("図書館ができたのは何年か。", "46", choices=choices, chunk_id="page-2")
    chunk = _chunks(*pages)[1]
    assert with_passage(written, chunk, can_hold_page_print=True).choices == choices
    with_print = replace(written, choices=(*choices[:3], "4 2013\n13"))
    assert with_passage(with_print, chunk, can_hold_page_print=True).choices == choices
    # The question parser has read the lines without the page number: this is its own text.
    rooms = replace(written, choices=(*choices[:3], "4 およそ 13"))
    assert with_passage(rooms, chunk).choices == rooms.choices


def test_a_vocabulary_question_ends_before_the_instruction_of_a_passage_and_stays_as_it_was() -> (
    None
):
    page = f"問題6 次の言葉に近いものを選びなさい。\n40 図書館\n{CHOICES}\n{PAGE}"
    alone = extract_jlpt_question_blocks(
        [SourceChunk(id="page-1", page_number=1, text=page.removesuffix(PAGE))], 10
    )

    assert extract_jlpt_question_blocks(_chunks(page), 1) == alone
    assert alone[0].passage is None and alone[0].item_kind is QuestionItemKind.VOCABULARY_SINGLE


@pytest.mark.parametrize("number", ["47 ", "47）", "（47）", "４７）", "47."])
def test_a_question_starts_at_its_own_number_not_at_the_passage_above_it(number: str) -> None:
    """A model can write the passage into the question."""

    page = PAGE.replace("47 美", f"{number}美")
    written = _written(f"{MUSEUM}\n{number}美術館の教室について正しいのはどれか。")

    question = with_passage(written, _chunks(page)[0])

    assert (question.source_question_number, question.question, question.passage) == (
        "47",
        "美術館の教室について正しいのはどれか。",
        MUSEUM,
    )


def _item(**fields) -> dict[str, object]:
    return {
        "chunk_id": "page-1",
        "question": "美術館の教室について正しいのはどれか。",
        "choices": CHOICES.split("\n"),
        "answer": "4 無料である",
        "confidence": 0.8,
        "source_excerpt": "47 美術館の教室について正しいのはどれか。",
        "passage": "A passage that the model made up.",
        "group_key": "made-up",
        "group_prompt": "Made up.",
        **fields,
    }


def test_a_question_written_by_a_model_gets_the_passage_of_the_source() -> None:
    # Two labels of its choices were lost, so only the model reads the question.
    damaged = CHOICES.replace("2 ", "").replace("3 ", "")
    chunk = _chunks(PAGE.removesuffix(CHOICES) + damaged)[0]

    question = admit_reasoning_item(_item(), {1: chunk}, {"page-1": chunk})

    assert isinstance(question, QuestionSuggestion)
    assert (question.passage, question.group_prompt) == (MUSEUM, INSTRUCTION)
    assert question.source_question_number is None


def test_a_question_read_from_the_page_does_not_come_again_from_a_model() -> None:
    chunk = _chunks(PAGE)[0]
    assert "美術館の教室について正しいのはどれか。" in [
        question.question for question in extract_jlpt_question_blocks([chunk], 10)
    ]

    for written in (
        "美術館の教室について正しいのはどれか。",
        "美術館の教室について 正しいのはどれか",
    ):
        item = _item(question=written, source_question_number="47")
        assert admit_reasoning_item(item, {1: chunk}, {"page-1": chunk}) == "already_read"


@pytest.mark.parametrize(
    "labels",
    [
        "１ ,２ ,３ ,４ ",
        "１．,２．,３．,４．",
        "1．,2．,3．,4．",
        "（１）,（２）,（３）,（４）",
        "Ａ：,Ｂ：,Ｃ：,Ｄ：",
    ],
)
def test_the_labels_that_a_model_wrote_can_have_full_width(labels: str) -> None:
    printed = [choice.split(" ")[1] for choice in CHOICES.split("\n")]
    choices = [label + text for label, text in zip(labels.split(","), printed, strict=True)]
    written = _written("美術館の教室について正しいのはどれか。", "47", choices=choices)

    assert is_already_read(written, _chunks(PAGE)[0])


@pytest.mark.parametrize("number", ["46", None])
def test_a_question_that_goes_on_over_a_page_does_not_come_again_from_the_second_page(
    number: str | None,
) -> None:
    stem = "図書館が夜も開くのはなぜか。"
    _, second = _chunks(f"{VOCABULARY}\n46", f"{stem}\n{CHOICES}")
    assert second.questions is not None and [q.number for q in second.questions.questions] == [46]
    item = _item(
        chunk_id="page-2", question=stem, source_excerpt=stem, source_question_number=number
    )

    assert admit_reasoning_item(item, {2: second}, {"page-2": second}) == "already_read"


@pytest.mark.parametrize("number", ["47", None])
def test_another_question_with_the_same_stem_is_kept(number: str | None) -> None:
    stem = "内容に合うのはどれか。"
    others = ["1 絵を習う", "2 一枚の前で話す", "3 港で働く", "4 毎日通う"]
    # Two labels were lost, so the second question was not read.
    damaged = "1 絵を習う\n一枚の前で話す\n港で働く\n4 毎日通う"
    (chunk,) = _chunks(f"{VOCABULARY}\n46 {stem}\n{CHOICES}\n47 {stem}\n{damaged}")
    assert chunk.questions is not None and [q.number for q in chunk.questions.questions] == [46]
    item = _item(
        question=stem,
        choices=others,
        answer=others[1],
        source_excerpt=stem,
        source_question_number=number,
    )

    assert isinstance(admit_reasoning_item(item, {1: chunk}, {"page-1": chunk}), QuestionSuggestion)
    read = item | {
        "choices": CHOICES.split("\n"),
        "answer": "4 無料である",
        "source_question_number": "46",
    }
    assert admit_reasoning_item(read, {1: chunk}, {"page-1": chunk}) == "already_read"


def test_a_blank_that_was_not_read_is_kept() -> None:
    text = f"問題7 次の文章を読んで、41から42の中に入る最もよいものを、1・2・3・4から一つ選びなさい。\n{LIBRARY}\n駅が近いので（41）と館長は言い、また（42）とも言う。"
    chunk, second = _chunks(text, f"41\n{CHOICES}\n42\n1 夜だ\n朝だ\n昼だ\n4 夕方だ")
    assert chunk.questions is not None and [q.number for q in chunk.questions.questions] == [41]
    others = ["1 夜だ", "2 朝だ", "3 昼だ", "4 夕方だ"]

    for stem, choices, is_read in (
        ("また（42）とも言う。", others, False),
        ("駅が近いので（ ）と館長は言い、", others, False),
        ("駅が近いので（ ）と館長は言い、", CHOICES.split("\n"), True),
        ("駅が近いので（41）と館長は言い、また（42）とも言う。", others, False),
    ):
        assert is_already_read(_written(stem, None, choices=choices), chunk) is is_read, stem

    # The number can also be that of another question on the page of the text.
    assert not is_already_read(_written("認識", "41", choices=others), chunk)
    # A figure in the sentence is no blank.
    year = "41年前から、駅が近いので（ ）と館長は言い、"
    assert not is_already_read(_written(year, None, choices=others), chunk)
    below = _written("（ ）", None, choices=CHOICES.split("\n"))
    assert is_already_read(below, second)
    assert not is_already_read(replace(below, choices=others), second)


@pytest.mark.parametrize("number", ["41", None])
def test_a_blank_of_a_cloze_text_does_not_come_again_from_the_page_of_the_text(
    number: str | None,
) -> None:
    text = f"問題7 次の文章を読んで、41から42の中に入る最もよいものを、1・2・3・4から一つ選びなさい。\n{LIBRARY}\n駅が近いので（41）と館長は言い、また（42）とも言う。"
    chunk, _ = _chunks(text, f"41\n{CHOICES}\n42\n{CHOICES}")

    assert is_already_read(_written("駅が近いので（41）と館長は言い、", number), chunk)
    assert not is_already_read(_written("職員の数は変わらないか。", "43"), chunk)


def test_a_wrong_number_does_not_lead_to_a_wrong_passage() -> None:
    chunk = _chunks(PAGE)[0]

    assert (
        with_passage(_written("美術館の教室について正しいのはどれか。", "46"), chunk).passage
        == MUSEUM
    )
    unknown = _written("この町の人口はどれくらいか。", "46")
    assert with_passage(unknown, chunk) == unknown


def test_a_question_asked_about_two_passages_of_a_page_gets_one_only_with_its_number() -> None:
    same = "筆者の考えに合うのはどれか。"
    page = PAGE.replace("図書館が夜も開くのはなぜか。", same)
    chunk = _chunks(page.replace("美術館の教室について正しいのはどれか。", same))[0]

    assert with_passage(_written(same), chunk).passage is None
    assert with_passage(_written(same, "46"), chunk).passage == LIBRARY
    assert with_passage(_written(same, "47"), chunk).passage == MUSEUM


def test_a_word_that_also_stands_in_a_passage_is_not_about_it() -> None:
    chunk = _chunks(PAGE)[0]

    for word in (_written("図書館", "40"), _written("自動の貸出機")):
        assert with_passage(word, chunk) == word


def test_a_word_with_the_number_of_a_reading_question_on_its_page_has_no_passage() -> None:
    page = (
        f"問題1 次の言葉の読み方を選びなさい。\n1 認識\n{CHOICES}\n"
        f"問題2 次の文章を読んで、答えとして最もよいものを一つ選びなさい。\n{LIBRARY}\n"
        f"1 図書館が夜も開くのはなぜか。\n{CHOICES}"
    )
    chunk = _chunks(page)[0]
    word, reading = extract_jlpt_question_blocks([chunk], 10)

    assert (word.question, word.passage) == ("認識", None)
    assert reading.passage == LIBRARY
    written = _written("認識", "1")
    assert with_passage(written, chunk) == written


def test_a_cloze_question_is_found_by_its_number_or_by_its_sentence() -> None:
    passage = (
        "朝の散歩を始めて一年になる。はじめは眠くて仕方がなかったが、(41)、\n"
        "今では休むと落ち着かない。犬も同じらしく、時間になると玄関で待っている。"
    )
    page, choices = _chunks(
        f"問題7 次の文章を読んで、41に入る最もよいものを一つ選びなさい。\n{passage}",
        "41\n1 それでも\n2 それなら\n3 それほど\n4 それから",
    )

    assert with_passage(_written("41", "41"), choices).passage == passage
    assert (
        with_passage(_written("はじめは眠くて仕方がなかったが、(　)、今では休むと"), page).passage
        == passage
    )


def test_a_question_whose_passage_is_not_certain_says_which_group_it_is_in() -> None:
    page = PAGE.replace("(2)\n", "").replace(MUSEUM, f"{MUSEUM}\n{LIBRARY}")
    first, second = extract_jlpt_question_blocks(_chunks(page), 10)

    assert (first.passage, second.passage) == (LIBRARY, None)
    assert second.item_kind is QuestionItemKind.GROUPED_QUESTION
    assert second.group_prompt == INSTRUCTION


GARDEN = (
    "The roof garden opens every Wednesday, and people who live here may bring a can for water.\n"
    "It stays closed when it rains; the next day is then written on the board beside the lift."
)
DAYS = "(A) Monday\n(B) Tuesday\n(C) Wednesday\n(D) Friday"
DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Friday"]


def _garden_item(question: str, **fields) -> dict[str, object]:
    return _item(
        question=question,
        choices=DAY_NAMES,
        answer="Wednesday",
        source_excerpt="(C) Wednesday",
        **fields,
    )


def _admitted(page: str, question: str, **fields) -> QuestionSuggestion:
    (chunk,) = _chunks(page)
    admitted = admit_reasoning_item(_garden_item(question, **fields), {1: chunk}, {"page-1": chunk})
    assert isinstance(admitted, QuestionSuggestion)
    return admitted


def test_a_read_question_below_a_text_without_an_instruction_is_about_a_text() -> None:
    text = "屋頂菜園每週三開放，住戶可以帶水壺上去澆水，但是不能摘別人種的番茄。\n下雨時不開放，管理員會在白板上寫明下一次的日期。番茄成熟以後，大家一起採收，平分給每一戶。"
    choices = "(1) 星期一\n(2) 星期二\n(3) 星期三\n(4) 星期五"
    page = f"{text}\n1.菜園哪一天開放？\n{choices}\n2.番茄什麼時候可以摘？\n{choices}"

    below = extract_jlpt_question_blocks(_chunks(page), 10)
    alone = extract_jlpt_question_blocks(_chunks(page.removeprefix(text)), 10)

    assert [question.item_kind for question in below] == [QuestionItemKind.ABOUT_A_TEXT] * 2
    assert [question.passage for question in below] == [None] * 2
    assert [question.item_kind for question in alone] == [QuestionItemKind.VOCABULARY_SINGLE] * 2


def test_a_question_of_a_model_is_found_below_the_text_by_its_stem() -> None:
    page = f"3. The market is on\n{DAYS}\n4. The hall is\nclosed\nopen\n" + (
        f"Part 2 Reading\n{GARDEN}\n5. When does the garden open?\n{DAYS}"
    )

    about_a_text = _admitted(page, "When does the garden open?")
    word = _admitted(page, "The market is on ____.")

    assert about_a_text.item_kind is QuestionItemKind.ABOUT_A_TEXT
    assert word.item_kind is QuestionItemKind.UNKNOWN


def test_a_stem_asked_with_and_without_a_text_says_nothing_without_its_number() -> None:
    stem = "Which day is it?"
    page = f"1. {stem}\n{DAYS}\nPart 2 Reading\n{GARDEN}\n2. {stem}\n{DAYS}"

    kinds = [
        _admitted(page, stem, source_question_number=number).item_kind
        for number in ("1", "2", None)
    ]

    assert kinds == [
        QuestionItemKind.UNKNOWN,
        QuestionItemKind.ABOUT_A_TEXT,
        QuestionItemKind.UNKNOWN,
    ]


@pytest.mark.parametrize("number", ["2", None])
def test_a_word_below_the_questions_about_a_text_is_not_taken_for_one_of_them(
    number: str | None,
) -> None:
    # Its choices have no labels, so only the model reads it.
    word = "2. The market is on ____.\nMonday\nTuesday\nWednesday\nFriday"
    page = f"{GARDEN}\n1. When does the garden open?\n{DAYS}\nPart 2 Vocabulary\n{word}"

    admitted = _admitted(page, "The market is on ____.", source_question_number=number)

    assert admitted.item_kind is QuestionItemKind.UNKNOWN


def test_a_number_that_disagrees_says_nothing() -> None:
    page = f"{GARDEN}\n1. When does the garden open?\n{DAYS}"

    admitted = _admitted(page, "When does the garden open?", source_question_number="9")

    assert admitted.item_kind is QuestionItemKind.UNKNOWN


@pytest.mark.parametrize(
    ("question", "kind"),
    [
        (
            "The clerk reads the table. On which day is the hall free?",
            QuestionItemKind.ABOUT_A_TEXT,
        ),
        # With the table nothing is missing.
        (
            "The clerk reads the table. On which day is the hall free?\nDay | Hall | Kitchen\n"
            "Monday | in use | free\nTuesday | in use | in use\nWednesday | free | in use",
            QuestionItemKind.UNKNOWN,
        ),
        # The question itself is damaged.
        ("The clerk reads the table. On which day is", QuestionItemKind.UNKNOWN),
    ],
)
def test_a_table_that_a_model_left_out_of_a_question_is_such_a_text(
    question: str, kind: QuestionItemKind
) -> None:
    page = (
        "7. The clerk reads the table. On which day is the hall free?\nDay | Hall | Kitchen\n"
        f"Monday | in use | free\nTuesday | in use | in use\nWednesday | free | in use\n{DAYS}"
    )

    assert _admitted(page, question).item_kind is kind


def test_a_model_cannot_claim_that_a_question_is_about_a_text() -> None:
    page = f"1. The market is on\n{DAYS}"

    admitted = _admitted(page, "The market is on ____.", item_kind="about_a_text")

    assert admitted.item_kind is QuestionItemKind.UNKNOWN


def test_a_recording_has_no_passages() -> None:
    chunk = SourceChunk(
        id="part", page_number=None, text=PAGE, locator_kind="time", start_ms=0, end_ms=9
    )
    (annotated,) = chunks_with_exam_content([chunk])

    assert annotated.passages.questions == ()
    assert {question.passage for question in extract_jlpt_question_blocks([annotated], 10)} == {
        None
    }


class _AnsweringModel:
    """Records the prompts of a chat and answers with the first choice."""

    provider = "ollama"
    model = "offline"

    def __init__(self) -> None:
        self.prompts: list[str] = []

    def json_chat_session(self, session):
        def chat(messages, **_options):
            self.prompts.append(messages[-1]["content"])
            return json.dumps({"answer": "1", "rationale": "図書館は夜も開く。", "confidence": 0.9})

        return session(chat)


def test_the_answer_is_inferred_with_the_passage_of_an_earlier_page() -> None:
    model = _AnsweringModel()
    result = ProviderQuestionWriting().generate(
        model,
        _chunks(f"{INSTRUCTION}\n(1)\n{LIBRARY}", f"46 図書館が夜も開くのはなぜか。\n{CHOICES}"),
        1,
        QuestionGenerationStrategy.HYBRID_REASONING,
    )

    assert [question.passage for question in result.suggestions] == [LIBRARY]
    assert f"Passage:\n{LIBRARY}\nQuestion: 図書館が夜も開くのはなぜか。" in model.prompts[0]
