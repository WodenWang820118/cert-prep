"""Gives a question the passage it is about, as it is printed in the source.

It does not matter who read the question from the page, the question parser or a language model:
the passage always comes from the text of the source.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
import re

from cert_prep_backend.authoring.domain.models import QuestionSuggestion, SourceChunk
from cert_prep_backend.authoring.domain.question_admission import (
    MIN_STEM_GROUNDING,
    grounded_share,
)
from cert_prep_backend.source_library.domain.exam_content import QuestionItemKind
from cert_prep_backend.source_library.domain.exam_pages import ExamLine
from cert_prep_backend.source_library.domain.exam_passages import PassageQuestion

# As many characters of a passage tell where it starts in the text of a choice.
_OPENING_CHARS = 12


def with_passage(suggestion: QuestionSuggestion, chunk: SourceChunk) -> QuestionSuggestion:
    """The question with its passage and the instruction of its group, and without the text of
    the next passage in its last choice. A question of no passage group stays as it is."""

    question = _question_in_source(suggestion, chunk)
    if question is not None:
        suggestion = replace(
            _from_its_number(suggestion, question),
            item_kind=QuestionItemKind.GROUPED_QUESTION,
            group_key=question.group_key,
            group_prompt=question.instruction,
            passage=question.passage.text if question.passage is not None else None,
        )
    return _ending_before(suggestion, _text_after(question, chunk))


def is_already_read(suggestion: QuestionSuggestion, chunk: SourceChunk) -> bool:
    """Whether the question parser read this question of a model from the source, too. A model
    also makes a cloze question from the page with its text: there the number is a blank."""

    read = [] if chunk.questions is None else chunk.questions.questions
    page = chunk.page_number
    if any(
        question.page.page_number == page and _is_the_same_stem(suggestion.question, question.stem)
        for question in read
    ):
        return True
    blanks = {
        (question.page.page_number, question.number)
        for question in read
        if question.stem == str(question.number)
    }
    number = (suggestion.source_question_number or "").strip()
    return any(
        number in ("", str(question.question_number))
        and page in {question.page_number, *question.passage.pages}
        and (number or _is_about(suggestion, question.passage.text))
        for question in chunk.passages.questions
        if question.passage is not None
        and (question.page_number, question.question_number) in blanks
    )


def _is_the_same_stem(one: str, other: str) -> bool:
    if "".join(one.split()) == "".join(other.split()):
        return True
    return min(grounded_share(one, other), grounded_share(other, one)) >= MIN_STEM_GROUNDING


def _question_in_source(
    suggestion: QuestionSuggestion, chunk: SourceChunk
) -> PassageQuestion | None:
    on_page = [q for q in chunk.passages.questions if q.page_number == chunk.page_number]
    # The parser takes a page number or a choice for the number of a question when the real one
    # is printed in a way it does not know; the question is then the last one in the stem.
    in_stem = [q for q in on_page if _find(suggestion.question, _first_chars(q.text)) is not None]
    if in_stem:
        return in_stem[-1]
    number = (suggestion.source_question_number or "").strip()
    same_number = [q for q in on_page if str(q.question_number) == number]
    for question in same_number:
        # A cloze question has only its number for a stem.
        if _is_about(suggestion, question.text) or not re.search(
            r"[^\W\d]", suggestion.question
        ):
            return question
    if len(_first_chars(suggestion.question)) < _OPENING_CHARS:
        # A word asked about on the same page can also stand in a passage or another question.
        return None
    return _of_one_group(
        [q for q in on_page if _is_about(suggestion, q.text)]
        or _questions_about_the_text(suggestion, chunk, number)
    )


def _is_about(suggestion: QuestionSuggestion, text: str) -> bool:
    return grounded_share(suggestion.question, text) >= MIN_STEM_GROUNDING


def _of_one_group(questions: Sequence[PassageQuestion]) -> PassageQuestion | None:
    """One of the questions, unless they are about different passages: papers ask the same
    question ("筆者の考えに合うのはどれか。") about several."""

    return questions[-1] if len({question.group_key for question in questions}) == 1 else None


def _questions_about_the_text(
    suggestion: QuestionSuggestion, chunk: SourceChunk, number: str
) -> list[PassageQuestion]:
    """The questions whose passage on this page has the stem: a cloze question can also be given
    as the sentence with its blank."""

    return [
        question
        for question in chunk.passages.questions
        if question.passage is not None
        and chunk.page_number in question.passage.pages
        and number in ("", str(question.question_number))
        and _is_about(suggestion, question.passage.text)
    ]


def _text_after(question: PassageQuestion | None, chunk: SourceChunk) -> list[str]:
    """How the texts open that a question on this page can run into: the next passage or the
    next instruction, also on the next page, and what is printed below the last question."""

    page = chunk.page_number
    if page is None:
        return []
    openings = [
        _opening(start) for start in chunk.passages.starts if start.page.page_number in (page, page + 1)
    ]
    on_page = [q for q in chunk.passages.questions if q.page_number == page]
    if on_page and question is on_page[-1]:
        openings += [
            # The parser drops the dash that follows a page number.
            _opening(end).rstrip("-")
            for end in chunk.passages.page_ends
            if end.page.page_number == page
        ]
    return openings


def _from_its_number(
    suggestion: QuestionSuggestion, question: PassageQuestion
) -> QuestionSuggestion:
    """The question without the text above its number that the parser took for its stem."""

    start = _find(suggestion.question, _first_chars(question.text))
    if start is None:
        return suggestion
    own = suggestion.question[start:].lstrip("（( ").removeprefix(str(question.question_number))
    return replace(
        suggestion,
        question=own.lstrip("）).．、 ") or suggestion.question,
        source_question_number=str(question.question_number),
    )


def _opening(line: ExamLine) -> str:
    return _first_chars(line.page.text[line.offset :])


def _ending_before(suggestion: QuestionSuggestion, openings: list[str]) -> QuestionSuggestion:
    if not suggestion.choices:
        return suggestion
    *others, last = suggestion.choices
    excerpt = suggestion.source_excerpt
    for opening in openings:
        last = _cut_before(last, opening)
        excerpt = _cut_before(excerpt, opening)
    if last == suggestion.choices[-1]:
        return suggestion
    answer = last if suggestion.answer == suggestion.choices[-1] else suggestion.answer
    return replace(suggestion, choices=(*others, last), answer=answer, source_excerpt=excerpt)


def _cut_before(text: str, opening: str) -> str:
    """The text up to the opening of another one. A short opening, such as a page number, only
    counts at the end of the text."""

    if len(opening) == _OPENING_CHARS:
        start = _find(text, opening)
    else:
        start = _find(text, opening, at_end=True)
    if start is None or len(re.sub(r"\W", "", text[:start])) < 2:
        # Something of the choice stays: its label alone is no choice.
        return text
    return text[:start].rstrip()


def _first_chars(text: str) -> str:
    return "".join(text.split())[:_OPENING_CHARS]


def _find(text: str, opening: str, *, at_end: bool = False) -> int | None:
    """Where these characters start in the text, whatever white space it has between them."""

    places = [index for index, character in enumerate(text) if not character.isspace()]
    compact = "".join(text[index] for index in places)
    found = compact.rfind(opening) if opening else -1
    if found < 0 or (at_end and found + len(opening) != len(compact)):
        return None
    return places[found]
