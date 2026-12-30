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
from cert_prep_backend.authoring.domain.question_text import (
    characters,
    choice_texts,
    number_in,
)
from cert_prep_backend.source_library.domain.exam_content import QuestionItemKind
from cert_prep_backend.source_library.domain.exam_labels import leading_number, matching_text
from cert_prep_backend.source_library.domain.exam_line_ends import ends_a_sentence
from cert_prep_backend.source_library.domain.exam_pages import ExamLine
from cert_prep_backend.source_library.domain.exam_passages import (
    MIN_PASSAGE_CHARS,
    PassageQuestion,
)
from cert_prep_backend.source_library.domain.exam_questions import ExamQuestion
from cert_prep_backend.source_library.domain.exam_unread_texts import QuestionWithoutInstruction

# As many characters of a passage tell where it starts in the text of a choice.
_OPENING_CHARS = 12


def with_passage(
    suggestion: QuestionSuggestion, chunk: SourceChunk, *, can_hold_page_print: bool = False
) -> QuestionSuggestion:
    """The question with its passage and the instruction of its group, and without the text of
    the next passage in its last choice, or what the page has below its text when a model wrote
    the question from the whole page. A question of no passage group stays as it is, but for the
    kind of one that is about a text which was not read."""

    question = _question_in_source(suggestion, chunk)
    if question is not None:
        suggestion = replace(
            _from_its_number(suggestion, question),
            item_kind=QuestionItemKind.GROUPED_QUESTION,
            group_key=question.group_key,
            group_prompt=question.instruction,
            passage=question.passage.text if question.passage is not None else None,
        )
    elif _is_about_an_unread_text(suggestion, chunk):
        suggestion = replace(suggestion, item_kind=QuestionItemKind.ABOUT_A_TEXT)
    openings = _text_after(chunk)
    if can_hold_page_print:
        openings += _page_print_after(question, chunk)
    return _ending_before(suggestion, openings)


def _is_about_an_unread_text(suggestion: QuestionSuggestion, chunk: SourceChunk) -> bool:
    """Whether the page shows a text for this question that it does not have: one above it, or a
    table between the question and its choices that a model left out."""

    questions = _without_instruction(suggestion, chunk)
    return bool(questions) and all(
        question.is_about_a_text or _has_a_part_left_out(suggestion.question, question.stem)
        for question in questions
    )


def _without_instruction(
    suggestion: QuestionSuggestion, chunk: SourceChunk
) -> list[QuestionWithoutInstruction]:
    """The question on the page; several where the page asks the same more than once."""

    on_page = [q for q in chunk.without_instruction if q.page_number == chunk.page_number]
    number = number_in(suggestion.source_question_number)
    if not re.search(r"[^\W\d]", suggestion.question):
        # A cloze question has only its number for a stem.
        return [q for q in on_page if q.number == number]
    shares = [grounded_share(suggestion.question, question.text) for question in on_page]
    best = max(shares, default=0.0)
    if best < MIN_STEM_GROUNDING:
        return []
    found = [q for q, share in zip(on_page, shares, strict=True) if share == best]
    return found if number is None else [q for q in found if q.number == number]


def _has_a_part_left_out(question: str, stem: str) -> bool:
    """Whether more is printed between the end of the question and its choices. A question that
    ends within a sentence is damaged itself."""

    if not ends_a_sentence(question):
        return False
    start = _find(stem, "".join(question.split())[-_OPENING_CHARS:])
    if start is None:
        return False
    return len("".join(stem[start:].split())) >= _OPENING_CHARS + MIN_PASSAGE_CHARS


def is_already_read(suggestion: QuestionSuggestion, chunk: SourceChunk) -> bool:
    """Whether the question parser read this question of a model from the source, too, on this
    page or over its edge. The stem alone does not tell: papers ask the same about several texts.
    The choices do together with the stem or the number, or one of them with both."""

    if chunk.questions is None:
        return False
    number = number_in(suggestion.source_question_number)
    for question in chunk.questions.questions:
        if chunk.page_number not in question.page_numbers:
            continue
        # A cloze question has no stem to compare.
        is_blank = number is None and question.stem == str(question.number)
        signs = [
            number == question.number,
            is_blank or _is_the_same_stem(suggestion.question, question.stem),
        ]
        shared = _shared_choices(suggestion, question)
        if (all(signs) and shared) or (any(signs) and shared * 2 > len(suggestion.choices)):
            return True
    return _is_a_read_blank(suggestion, number, chunk, chunk.questions.questions)


def _is_a_read_blank(
    suggestion: QuestionSuggestion,
    number: int | None,
    chunk: SourceChunk,
    questions: Sequence[ExamQuestion],
) -> bool:
    """A model also makes a cloze question from the page with its text. The number can be that of
    another question there, and a figure in the sentence need not be a blank: the choices tell."""

    read = {
        (question.page.page_number, question.number): question
        for question in questions
        if question.stem == str(question.number)
    }
    blanks = [
        read[question.page_number, question.question_number]
        for question in chunk.passages.questions
        if question.passage is not None
        and (question.page_number, question.question_number) in read
        and chunk.page_number in {question.page_number, *question.passage.pages}
        and number in (None, question.question_number)
        and (number is not None or _is_about(suggestion, question.passage.text))
    ]
    return any(
        _shared_choices(suggestion, question) * 2 > len(suggestion.choices) for question in blanks
    )


def _is_the_same_stem(one: str, other: str) -> bool:
    if characters(one) == characters(other):
        return True
    return min(grounded_share(one, other), grounded_share(other, one)) >= MIN_STEM_GROUNDING


def _shared_choices(suggestion: QuestionSuggestion, question: ExamQuestion) -> int:
    """How many choices are the same, with or without the label a model wrote before them."""

    printed = {characters(choice) for choice in question.choices}
    return sum(
        not printed.isdisjoint(map(characters, choice_texts(choice)))
        for choice in suggestion.choices
    )


def _question_in_source(
    suggestion: QuestionSuggestion, chunk: SourceChunk
) -> PassageQuestion | None:
    on_page = [q for q in chunk.passages.questions if q.page_number == chunk.page_number]
    # A model can write the passage, or the questions above, into the stem; the question is then
    # the last one in it.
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


def _text_after(chunk: SourceChunk) -> list[str]:
    """How the texts open that a question on this page can run into: the next passage or the
    next instruction, also on the next page."""

    page = chunk.page_number
    if page is None:
        return []
    return [
        _opening(start) for start in chunk.passages.starts if start.page.page_number in (page, page + 1)
    ]


def _page_print_after(question: PassageQuestion | None, chunk: SourceChunk) -> list[str]:
    """What is printed below the last question of the page."""

    on_page = [q for q in chunk.passages.questions if q.page_number == chunk.page_number]
    if not on_page or question is not on_page[-1]:
        return []
    return [
        # A dash behind a page number can be left out.
        _opening(end).rstrip("-")
        for end in chunk.passages.page_ends
        if end.page.page_number == chunk.page_number
    ]


def _from_its_number(
    suggestion: QuestionSuggestion, question: PassageQuestion
) -> QuestionSuggestion:
    """The question without the text above its number that a model wrote into its stem."""

    start = _find(suggestion.question, _first_chars(question.text))
    if start is None:
        return suggestion
    own = suggestion.question[start:]
    number = leading_number(matching_text(own))
    return replace(
        suggestion,
        question=own[0 if number is None else number.end :] or suggestion.question,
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
    counts at the end of the text and behind white space: "2013" ends with no page number."""

    if len(opening) == _OPENING_CHARS:
        start = _find(text, opening)
    else:
        start = _find(text, opening, at_end=True)
        if start and not text[start - 1].isspace():
            return text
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
