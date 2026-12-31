"""Questions that ask for the choice at the star, with and without their blanks. All text is
invented."""

from __future__ import annotations

from dataclasses import replace

import pytest

from cert_prep_backend.authoring.domain.deterministic_parser import extract_jlpt_question_blocks
from cert_prep_backend.authoring.domain.exam_chunks import chunks_with_exam_content
from cert_prep_backend.authoring.domain.models import (
    AnswerKeySource,
    QuestionGenerationStrategy,
    QuestionSuggestion,
    SourceChunk,
)
from cert_prep_backend.authoring.domain.order_questions import (
    as_order_question,
    has_unread_blanks,
)
from cert_prep_backend.authoring.domain.page_parts import is_of_another_part, page_parts
from cert_prep_backend.authoring.domain.question_admission import AdmissionRejection
from cert_prep_backend.authoring.infrastructure.question_jobs import (
    _generate_fast_first_questions,
)
from cert_prep_backend.authoring.infrastructure.question_writing import ProviderQuestionWriting
from cert_prep_backend.authoring.infrastructure.reasoning_parser import admit_reasoning_item
from cert_prep_backend.source_library.domain.exam_content import QuestionItemKind

STAR = "問題6 次の文の★に入る最もよいものを、1・2・3・4から一つ選びなさい。"
GRAMMAR = "問題5 次の文の( )に入れるのに最もよいものを、1・2・3・4から一つ選びなさい。"
CHOICES = ("池の", "白い", "鳥が", "そばで")
PRINTED = "\n".join(f"{label} {choice}" for label, choice in enumerate(CHOICES, 1))
WITH_STAR = f"36 朝の公園では\n★\n楽しそうに歌っている。\n{PRINTED}"
WITHOUT_STAR = f"37 夕方の公園では\n静かに眠っている。\n{PRINTED}"
WITH_BLANKS = f"38 夜の公園では ＿＿ ＿＿ ＿★＿ ＿＿ もう何も聞こえない。\n{PRINTED}"
FILL_IN = f"35 雨が( )出かけた。\n{PRINTED}"
ALPHABET = "\n".join(f"({letter}) {choice}" for letter, choice in zip("ABCD", CHOICES, strict=True))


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


def _question(stem: str, **fields) -> QuestionSuggestion:
    values = dict(
        chunk_id="page-1",
        question=stem,
        choices=CHOICES,
        answer="白い",
        answer_key_source="ai_inferred",
        rationale="",
        citation_page=1,
        source_excerpt="",
    )
    return QuestionSuggestion(**{**values, **fields})


def _word_order(stem: str) -> QuestionSuggestion:
    return _question(stem, item_kind=QuestionItemKind.WORD_ORDER)


def test_a_question_below_the_instruction_is_one_also_when_its_star_was_lost() -> None:
    read = extract_jlpt_question_blocks(
        _chunks(f"{GRAMMAR}\n{FILL_IN}\n{STAR}\n{WITH_STAR}", f"{WITHOUT_STAR}\n{WITH_BLANKS}")
    )

    assert [
        (question.source_question_number, question.item_kind, has_unread_blanks(question))
        for question in read
    ] == [
        ("35", QuestionItemKind.GROUPED_QUESTION, False),
        ("36", QuestionItemKind.WORD_ORDER, True),
        ("37", QuestionItemKind.WORD_ORDER, True),
        ("38", QuestionItemKind.WORD_ORDER, False),
    ]


@pytest.mark.parametrize(
    "row",
    [
        "＿＿ ＿＿ ★ ＿＿",
        "___ _★_ ___ ___",
        "＿＿ ＿＿★＿＿",
        "（　） （　） （★） （　）",
        "□ □ ★ □",
        "―― ―― ★ ――",
    ],
)
def test_a_question_with_its_blanks_is_complete(row: str) -> None:
    assert not has_unread_blanks(_word_order(f"朝の公園では {row} 楽しそうに歌っている。"))
    assert not has_unread_blanks(_word_order(f"朝の公園では{row}歌っている。"))


def test_some_of_the_blanks_tell_a_wrong_place() -> None:
    assert has_unread_blanks(_word_order("朝の公園では ＿＿ ★ 楽しそうに歌っている。"))


@pytest.mark.parametrize(
    ("stem", "choices"),
    [
        ("この文章の ★ について、筆者の考えに合うものを選びなさい。", CHOICES),
        ("この店の評価は ★ ですか。", ("はい", "いいえ", "わからない", "書いていない")),
        ("朝の公園では ★ 楽しそうに歌っている。", CHOICES),
    ],
)
def test_a_star_without_the_instruction_tells_nothing(stem: str, choices: tuple[str, ...]) -> None:
    page = "\n".join((stem, *(f"{label} {choice}" for label, choice in enumerate(choices, 1))))
    question = _question(stem, choices=choices, answer=choices[0])

    assert as_order_question(question, *_chunks(page)) == question


def _admitted(page: str, **fields) -> QuestionSuggestion | AdmissionRejection:
    (chunk,) = _chunks(page)
    return _admitted_from(chunk, **fields)


def _admitted_from(chunk: SourceChunk, **fields) -> QuestionSuggestion | AdmissionRejection:
    item = {
        "chunk_id": "page-1",
        "question": "朝の公園では ★ 楽しそうに歌っている。",
        "choices": list(CHOICES),
        "answer": "白い",
        "answer_key_source": "ai_inferred",
        "rationale": "因為白色。",
        "source_excerpt": "朝の公園では",
        "confidence": 0.9,
        **fields,
    }
    return admit_reasoning_item(item, {1: chunk}, {"page-1": chunk})


# Only a model reads choices with letters.
MODEL_PAGE = f"{STAR}\n36 朝の公園では\n★\n楽しそうに歌っている。\n{ALPHABET}"


@pytest.mark.parametrize(
    "fields",
    [
        {},
        {"question": "朝の公園では ＿＿ ＿＿ ★ ＿＿ 楽しそうに歌っている。"},
        {"question": "朝の公園では ＿＿ 楽しそうに歌っている。"},
        # The choices in place of the blanks, and behind the sentence.
        {"question": "朝の公園では (A) 池の (B) 白い (C) 鳥が (D) そばで 楽しそうに歌っている。"},
        {"question": "朝の公園では ＿＿ ★ ＿＿ 楽しそうに歌っている。 (A) 池の (B) 白い (C) 鳥が (D) そばで"},
        # It need not have an answer, or a right one.
        {"answer": ""},
        {"answer": "黒い"},
        {"answer": "黒い", "answer_key_source": "source"},
    ],
)
def test_a_question_of_a_model_is_taken_without_the_answer_it_gives(fields) -> None:
    question = _admitted(MODEL_PAGE, **fields)

    assert isinstance(question, QuestionSuggestion)
    assert question.item_kind is QuestionItemKind.WORD_ORDER
    assert has_unread_blanks(question)
    assert question.question.replace("★ ", "") == "朝の公園では 楽しそうに歌っている。"
    assert (question.answer, question.answer_key_source) == ("", AnswerKeySource.MANUAL)
    assert (question.rationale, question.rationale_origin) == ("", None)


@pytest.mark.parametrize(
    "printed",
    [
        "夜の公園では ＿＿ ＿＿ ★ ＿＿ もう何も聞こえない。",
        # The reading above a word, a letter that was read wrongly, other lines for the blanks.
        "夜の こうえん 公園では ＿＿ ＿＿ ★ ＿＿ もう何も聞こえない。",
        "夜の公圏では ＿＿ ＿＿ ★ ＿＿ もう何も聞こえない。",
        "夜の公園では __ __ _★_ __ もう何も聞こえない。",
    ],
)
def test_the_blanks_that_the_page_prints_stay_as_the_model_wrote_them(printed: str) -> None:
    stem = "夜の公園では ＿＿ ＿＿ ★ ＿＿ もう何も聞こえない。"

    question = _admitted(
        f"{STAR}\n36 {printed}\n{ALPHABET}", question=stem, source_excerpt="もう何も"
    )

    assert isinstance(question, QuestionSuggestion)
    assert question.question == stem
    assert question.item_kind is QuestionItemKind.WORD_ORDER
    assert (question.answer, question.answer_key_source) == ("", AnswerKeySource.MANUAL)
    assert (question.rationale, question.confidence) == ("", None)
    assert not has_unread_blanks(question)


def test_the_blanks_of_another_question_are_not_its_own() -> None:
    page = (
        f"{STAR}\n36 彼は ＿＿ ＿＿ ★ ＿＿ と思います。\n{ALPHABET}\n"
        f"37 彼は ★ と思います。\n{ALPHABET}"
    )

    question = _admitted(
        page, question="彼は ＿＿ ★ ＿＿ ＿＿ と思います。", source_excerpt="と思います"
    )

    assert isinstance(question, QuestionSuggestion)
    assert (question.question, question.answer) == ("彼は ★ と思います。", "")


@pytest.mark.parametrize(
    ("printed", "stem"),
    [
        (
            "次の広告の★について、〔 〕に入るものはどれか。",
            "次の広告の★について、（　）に入るものはどれか。",
        ),
        ("お勧めの ★★★ の店はどれか。", "おすすめの ★★★ の店はどれか。"),
        ("朝の公園では ★ 歌っている鳥が（　）。", "朝の公園では ＿＿ ★ 歌っている鳥が（　）。"),
    ],
)
def test_the_words_of_another_kind_of_question_stay(printed: str, stem: str) -> None:
    question = _admitted(
        f"{GRAMMAR}\n35 {printed}\n{ALPHABET}", question=stem, source_excerpt=printed[-8:]
    )

    assert isinstance(question, QuestionSuggestion)
    assert (question.question, question.answer) == (stem, "白い")


def test_its_place_in_a_long_page_is_found_without_the_blanks_of_the_model() -> None:
    # It stands in the text that both parts have, and is whole in the second one for certain.
    text = "空はとても青い。\n"
    (chunk,) = _chunks(f"{text * 180}{MODEL_PAGE}\n{text * 180}")
    first, second = page_parts(chunk)[:2]
    stem = "朝の公園では ＿＿ ＿＿ ★ ＿＿ 楽しそうに歌っている。"

    questions = [_admitted_from(part, question=stem) for part in (first, second)]

    assert [question.question for question in questions] == ["朝の公園では ★ 楽しそうに歌っている。"] * 2
    assert [
        is_of_another_part(question, part)
        for question, part in zip(questions, (first, second), strict=True)
    ] == [True, False]


def test_a_printed_answer_of_a_whole_row_stays() -> None:
    stem = "夜の公園では ＿＿ ＿＿ ★ ＿＿ もう何も聞こえない。"

    question = _admitted(
        f"{STAR}\n36 {stem}\n{ALPHABET}",
        question=stem,
        answer_key_source="source",
        source_excerpt="もう何も",
    )

    assert isinstance(question, QuestionSuggestion)
    assert question.question == stem
    assert (question.answer, question.answer_key_source) == ("白い", AnswerKeySource.SOURCE)
    assert question.rationale == "因為白色。"
    assert question.confidence == 0.9
    assert not has_unread_blanks(question)


def test_an_answer_that_the_source_prints_stays() -> None:
    question = _admitted(MODEL_PAGE, answer_key_source="source")

    assert isinstance(question, QuestionSuggestion)
    assert (question.answer, question.answer_key_source) == ("白い", AnswerKeySource.SOURCE)
    assert has_unread_blanks(question)


def test_another_question_of_a_model_still_needs_its_answer() -> None:
    page = f"{GRAMMAR}\n35 雨が( )出かけた。\n{ALPHABET}"
    fields = {"question": "雨が( )出かけた。", "source_excerpt": "雨が"}

    assert _admitted(page, **fields, answer="") is AdmissionRejection.INCOMPLETE_ITEM
    assert _admitted(page, **fields, answer="黒い") is AdmissionRejection.ANSWER_NOT_IN_CHOICES
    claimed = _admitted(page, **fields, item_kind="word_order")
    assert isinstance(claimed, QuestionSuggestion)
    assert claimed.item_kind is QuestionItemKind.UNKNOWN
    assert claimed.answer == "白い"


class Writer:
    """Answers every question it is asked about."""

    provider = "ollama"
    model = "synthetic"

    def __init__(self) -> None:
        self.asked: list[str | None] = []

    def write_fast_first_question(self, _chunk, candidate, **_options) -> QuestionSuggestion:
        self.asked.append(candidate.source_question_number)
        return replace(candidate, answer=candidate.choices[0], answer_key_source="ai_inferred")


def test_no_model_is_asked_for_an_answer_that_the_page_does_not_tell() -> None:
    writer = Writer()
    chunks = _chunks(f"{GRAMMAR}\n{FILL_IN}\n{STAR}\n{WITH_STAR}", f"{WITHOUT_STAR}\n{WITH_BLANKS}")
    pages: list[tuple[int, int]] = []

    result = ProviderQuestionWriting(
        report_progress=lambda done, total: pages.append((done, total))
    ).generate(writer, chunks, 3, QuestionGenerationStrategy.HYBRID_REASONING)

    # They count among the questions the learner asked for.
    answers = {question.source_question_number: question.answer for question in result.suggestions}
    assert answers == {"35": "1 池の", "36": "", "37": ""}
    assert result.unavailable_blocks == []
    assert writer.asked == ["35"]
    assert pages[-1] == (1, 1)


def test_no_model_is_asked_for_a_whole_row() -> None:
    writer = Writer()
    chunks = _chunks(f"{GRAMMAR}\n{FILL_IN}\n{STAR}\n{WITH_BLANKS}")

    result = ProviderQuestionWriting().generate(
        writer, chunks, 3, QuestionGenerationStrategy.HYBRID_REASONING
    )

    answers = {question.source_question_number: question.answer for question in result.suggestions}
    assert answers == {"35": "1 池の", "38": ""}
    assert writer.asked == ["35"]


@pytest.mark.parametrize(
    ("page", "first", "asked"),
    [
        (f"{STAR}\n{WITH_BLANKS}", "38", []),
        (f"{STAR}\n{WITHOUT_STAR}\n{WITH_BLANKS}", "37", []),
        (f"{GRAMMAR}\n{FILL_IN}\n{STAR}\n{WITH_BLANKS}", "35", ["35"]),
        (f"{STAR}\n{WITH_STAR}\n{WITHOUT_STAR}", "36", []),
    ],
)
def test_the_first_question_of_a_page_is_one_that_can_be_practised(page, first, asked) -> None:
    writer = Writer()
    (chunk,) = _chunks(page)

    (question,) = _generate_fast_first_questions(
        writer, chunk, 1, QuestionGenerationStrategy.HYBRID_REASONING,
        writing=ProviderQuestionWriting(),
    )

    assert question.source_question_number == first
    assert bool(question.answer) == bool(asked)
    assert writer.asked == asked
