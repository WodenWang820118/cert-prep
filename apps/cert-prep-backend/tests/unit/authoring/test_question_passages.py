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
    with_passage,
)
from cert_prep_backend.authoring.infrastructure.question_writing import (
    write_questions_with_annotations_for_strategy,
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
INSTRUCTION = "問題8 次の(1)から(2)の文章を読んで、答えとして最もよいものを、1・2・3・4から一つ選びなさい。"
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


def test_a_vocabulary_question_ends_before_the_instruction_of_a_passage_and_stays_as_it_was() -> None:
    page = f"問題6 次の言葉に近いものを選びなさい。\n40 図書館\n{CHOICES}\n{PAGE}"
    alone = extract_jlpt_question_blocks(
        [SourceChunk(id="page-1", page_number=1, text=page.removesuffix(PAGE))], 10
    )

    assert extract_jlpt_question_blocks(_chunks(page), 1) == alone
    assert alone[0].passage is None and alone[0].item_kind is QuestionItemKind.VOCABULARY_SINGLE


def test_a_question_starts_at_its_own_number_not_at_the_passage_above_it() -> None:
    # The parser does not know the form "46）" and takes the last choice above for a number.
    page = PAGE.replace("46 図", "46）図").replace("47 美", "47）美")
    questions = extract_jlpt_question_blocks(_chunks(page), 10)

    assert [(q.source_question_number, q.question, q.passage) for q in questions][-1] == (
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

    for written in ("美術館の教室について正しいのはどれか。", "美術館の教室について 正しいのはどれか"):
        item = _item(question=written, source_question_number="47")
        assert admit_reasoning_item(item, {1: chunk}, {"page-1": chunk}) == "already_read"


@pytest.mark.parametrize("number", ["41", None])
def test_a_blank_of_a_cloze_text_does_not_come_again_from_the_page_of_the_text(
    number: str | None,
) -> None:
    text = f"問題7 次の文章を読んで、41から42の中に入る最もよいものを、1・2・3・4から一つ選びなさい。\n{LIBRARY}\n駅が近いので（41）と館長は言い、また（42）とも言う。"
    chunk, _ = _chunks(text, f"41\n{CHOICES}\n42\n{CHOICES}")
    item = _item(
        question="駅が近いので（41）と館長は言い、",
        source_excerpt="駅が近いので（41）と館長は言い、",
        source_question_number=number,
    )

    assert admit_reasoning_item(item, {1: chunk}, {"page-1": chunk}) == "already_read"
    other = item | {"question": "職員の数は変わらないか。", "source_question_number": "43",
                    "source_excerpt": "職員の数は変わらないが"}
    assert isinstance(admit_reasoning_item(other, {1: chunk}, {"page-1": chunk}), QuestionSuggestion)


def test_a_wrong_number_does_not_lead_to_a_wrong_passage() -> None:
    chunk = _chunks(PAGE)[0]

    assert with_passage(_written("美術館の教室について正しいのはどれか。", "46"), chunk).passage == MUSEUM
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
    assert with_passage(_written("はじめは眠くて仕方がなかったが、(　)、今では休むと"), page).passage == passage


def test_a_question_whose_passage_is_not_certain_says_which_group_it_is_in() -> None:
    page = PAGE.replace("(2)\n", "").replace(MUSEUM, f"{MUSEUM}\n{LIBRARY}")
    first, second = extract_jlpt_question_blocks(_chunks(page), 10)

    assert (first.passage, second.passage) == (LIBRARY, None)
    assert second.item_kind is QuestionItemKind.GROUPED_QUESTION
    assert second.group_prompt == INSTRUCTION


def test_a_recording_has_no_passages() -> None:
    chunk = SourceChunk(
        id="part", page_number=None, text=PAGE, locator_kind="time", start_ms=0, end_ms=9
    )
    (annotated,) = chunks_with_exam_content([chunk])

    assert annotated.passages.questions == ()
    assert {question.passage for question in extract_jlpt_question_blocks([annotated], 10)} == {None}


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
    result = write_questions_with_annotations_for_strategy(
        model,
        _chunks(f"{INSTRUCTION}\n(1)\n{LIBRARY}", f"46 図書館が夜も開くのはなぜか。\n{CHOICES}"),
        1,
        QuestionGenerationStrategy.HYBRID_REASONING,
    )

    assert [question.passage for question in result.suggestions] == [LIBRARY]
    assert f"Passage:\n{LIBRARY}\nQuestion: 図書館が夜も開くのはなぜか。" in model.prompts[0]
