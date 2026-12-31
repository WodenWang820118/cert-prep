"""Questions that ask which choice stands at the star in a row of blanks.

No answer that a model infers for one is taken, whether or not the row of blanks was read: a whole
row is right about as often as chance. An answer printed in the source stays. ``has_unread_blanks``
says only whether that row was read.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
import re
from typing import Protocol
import unicodedata

from cert_prep_backend.authoring.domain.models import (
    AnswerKeySource,
    QuestionSuggestion,
    SourceChunk,
)
from cert_prep_backend.authoring.domain.question_admission import (
    MIN_STEM_GROUNDING,
    grounded_share,
    has_printed_choices,
)
from cert_prep_backend.source_library.domain.exam_content import (
    QuestionItemKind,
    QuestionItemKindValue,
)

_STAR = "[★☆]"
# A star is also printed on the line of its blank.
_STAR_PLACE = rf"(?:_*{_STAR}_*|[(\[]\s*{_STAR}\s*[)\]])"
_BLANK = r"(?:_+|[ー—―─-]{2,}|…+|[□■]|\(\s*\)|\[\s*\])"
_PLACE = re.compile(rf"{_STAR_PLACE}|{_BLANK}")
# A row is also printed with a comma between its places ("____、____、★、____").
_BETWEEN_PLACES = r"\s*(?:[、,]\s*)?"
_ROW = rf"(?:{_STAR_PLACE}|{_BLANK})(?:{_BETWEEN_PLACES}(?:{_STAR_PLACE}|{_BLANK}))*"
# A dash or dots.
_IS_TEXT = re.compile(r"[ー—―─\-…\s]+")
# A reading above a word or a letter that was read wrongly can stand farther from the blanks.
_CHARS_BESIDE_THE_BLANKS = 2


class _AskedQuestion(Protocol):
    """A question that is stored or still to be stored."""

    @property
    def question(self) -> str: ...
    @property
    def choices(self) -> Sequence[str]: ...
    @property
    def item_kind(self) -> QuestionItemKindValue: ...


class _WithAnswer(_AskedQuestion, Protocol):
    @property
    def answer(self) -> str | None: ...
    @property
    def answer_key_source(self) -> AnswerKeySource | str: ...


def has_unread_blanks(question: _AskedQuestion) -> bool:
    """Whether a question asks for the choice at the star and does not show which place that is."""

    return question.item_kind == QuestionItemKind.WORD_ORDER and not _is_whole(
        question.question, len(question.choices)
    )


def is_left_to_the_learner(question: _WithAnswer) -> bool:
    """Whether this order question has no answer printed in the source."""

    printed = (
        question.answer_key_source == AnswerKeySource.SOURCE
        and question.answer in question.choices
    )
    return question.item_kind == QuestionItemKind.WORD_ORDER and not printed


def as_order_question(suggestion: QuestionSuggestion, chunk: SourceChunk) -> QuestionSuggestion:
    """The question with its kind, if it asks for the choice at the star. An answer a model inferred
    is taken off; one that the source prints stays."""

    if not _stands_among_order_questions(suggestion.question, suggestion.choices, chunk):
        return suggestion
    order_question = replace(suggestion, item_kind=QuestionItemKind.WORD_ORDER)
    if not is_left_to_the_learner(order_question):
        return order_question
    return replace(
        order_question,
        answer="",
        answer_key_source=AnswerKeySource.MANUAL,
        rationale="",
        confidence=None,
    )


def needs_no_answer(stem: str, choices: Sequence[str], chunk: SourceChunk) -> bool:
    """Whether an extracted item asks for the choice at the star, so it needs no answer."""

    return _stands_among_order_questions(stem, choices, chunk)


def without_invented_blanks(stem: str, choices: Sequence[str], chunk: SourceChunk) -> str:
    """The stem without the blanks that a model wrote around the star, or in place of it. They are
    the page's own only when it prints a whole row at one single place beside these words."""

    bare = _without_blanks(stem)
    if (
        bare == stem
        or not _stands_among_order_questions(bare, choices, chunk)
        or _is_printed_whole(stem, len(choices), chunk.raw_or_text())
    ):
        return stem
    return bare


def _stands_among_order_questions(stem: str, choices: Sequence[str], chunk: SourceChunk) -> bool:
    page = chunk.page_number
    if page is None or not re.search(r"[^\W\d]", stem):
        # A cloze question has only its number for a stem.
        return False
    # The choices can stand on the next page.
    text = "\n".join(chunk.order_question_texts.get(number, "") for number in (page, page + 1))
    return has_printed_choices(choices, text) and grounded_share(stem, text) >= MIN_STEM_GROUNDING


def _without_blanks(stem: str) -> str:
    for row in reversed(list(re.finditer(_ROW, _in_one_width(stem)))):
        if _IS_TEXT.fullmatch(row[0]) or not re.search(_BLANK, row[0]):
            continue
        before, behind = stem[: row.start()].rstrip(), stem[row.end() :].lstrip()
        stem = " ".join(filter(None, (before, *re.findall(_STAR, row[0]), behind)))
    return stem


def _is_printed_whole(stem: str, choice_count: int, page: str) -> bool:
    row = next((row for row in re.finditer(_ROW, _in_one_width(stem)) if _has_a_star(row[0])), None)
    if row is None:
        return False
    before = "".join(stem[: row.start()].split())[-_CHARS_BESIDE_THE_BLANKS:]
    behind = "".join(stem[row.end() :].split())[:_CHARS_BESIDE_THE_BLANKS]
    opening, following = (
        r"\s*".join(map(re.escape, _in_one_width(text))) for text in (before, behind)
    )
    found = re.findall(rf"{opening}\s*({_ROW})\s*{following}", _in_one_width(page))
    rows = [printed for printed in found if _has_a_star(printed)]
    return len(rows) == 1 and _is_whole(rows[0], choice_count)


def _is_whole(text: str, choice_count: int) -> bool:
    """Whether the text has a row with the star and a place for each choice."""

    rows = re.findall(_ROW, _in_one_width(text))
    return any(_has_a_star(row) and choice_count in _places(row) for row in rows)


def _has_a_star(row: str) -> bool:
    return re.search(_STAR, row) is not None


def _places(row: str) -> tuple[int, int]:
    """How many places a row has: a line that touches the star is its own place, or another one."""

    lines_at_the_star = re.findall(rf"_+(?={_STAR})|(?<={_STAR})_+", row)
    places = len(_PLACE.findall(row))
    return places, places + len(lines_at_the_star)


def _in_one_width(text: str) -> str:
    """The text in half width, with every character at its place."""

    return "".join(
        same if len(same := unicodedata.normalize("NFKC", character)) == 1 else character
        for character in text
    )
