"""The four choices of one question, read from the lines between its number and the next question.

The labels 1 to 4 lead the way. They stand on lines of their own, before the text of a choice, or
several on one line when the choices are printed in columns. One of the four can be lost in
recognition; the text without a label is a choice only where the lines show where it starts and
ends. Otherwise the question has no certain choices, and says so.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from enum import StrEnum
from os.path import commonprefix
import re

from .exam_choice_labels import (
    LINES_OF_A_WRAPPED_CHOICE,
    ChoiceLabel,
    QuestionLine,
    choice_labels,
)
from .exam_labels import CHOICE_LABELS, inline_labels, leading_number, matching_text
from .exam_lettered_choices import has_lettered_choices
from .exam_line_ends import (
    can_go_on,
    ends_a_sentence,
    ends_with_a_full_stop,
    goes_on_with_a_name,
    is_open,
)
from .exam_pages import printed_width

_MAX_CHOICE_CHARS = 500
_CONTINUES = re.compile(r"\s*[）)」』、。,]")
_READING = re.compile(r"\s*[ぁ-ゖ]{1,14}\s*")
# The last characters of a sentence that did not fit on its line.
_REST_OF_A_SENTENCE = re.compile(r"\s*[ぁ-ゖ]{1,2}\s*")
# A small letter opens no sentence, but it can be the letter of a list: "a.".
_GOES_ON_IN_SMALL_LETTERS = re.compile(r"\s*[a-z](?![.．)）:：\]])")
# The number of the next passage of a group.
_MARKER = re.compile(r"\s*[（(]\s*\d{1,2}\s*[）)]\s*")
_PART_OF_THE_EXAM = re.compile(r"\s*第\s*[\d一二三四五六]{1,2}\s*部(?:分)?(?:\s|$)")
# A section can be named in a choice. A footer stands apart even below "check in".
_SECTION = re.compile(
    r"\s*(?:part|section)\s+(?:\d{1,2}|[ivx]{1,4})"
    r"(?:(?P<subsection>[.．]\d)|\s*(?:$|[:：.-]\s*\S))",
    re.IGNORECASE,
)
_FOOTER = re.compile(
    r"\s*(?:continued\s+on\s+(?:the\s+)?next\s+page|page\s+\d{1,3}\s+of\s+\d{1,3})\s*",
    re.IGNORECASE,
)
# What typesetting moves to the next line to keep a word or a bracket whole.
_ROOM_LEFT_IN_A_FULL_LINE = 4
# A sentence that asks something can name such a question: "質問 1 の答えはどれか。"
_LISTENING_IN_A_LINE = re.compile(r"(?:^|\s)(?:\d+\s*番|質問\s*\d+)(?:\s|$)(?!.*か[。？?]?\s*$)")
_FORM = re.compile(
    r"(?:言語知識|日本語能力試験|N[1-5](?:\s|$)"
    r"|(?:解答(?:用紙|欄)|受験番号|氏名|(?:配点|得点)表)(?:[\s:：]|$)|ページ\s*\d+(?:[\s/／]|$))"
)
_OPENS_A_NOTE_OR_A_LIST = re.compile(r"\s*[\d（(]")
_FIFTH_IN_COLUMNS = re.compile(r"(?<=\s)5(?:[.．]\s*|\s+)\S")
_FIRST_CHOICE_AGAIN = re.compile(r"[。?？]\s*1(?!\d|[.．]\d)")


class QuestionUnreadable(StrEnum):
    """Why the lines at the number of a question give no question."""

    CHOICES_NOT_FOUND = "choices_not_found"
    CHOICE_WITHOUT_LABEL = "choice_without_label"
    CHOICE_NOT_USABLE = "choice_not_usable"
    MORE_THAN_FOUR_CHOICES = "more_than_four_choices"
    END_OF_CHOICE_NOT_FOUND = "end_of_choice_not_found"
    STEM_NOT_FOUND = "stem_not_found"
    PAGE_NUMBER_NOT_CERTAIN = "page_number_not_certain"


@dataclass(frozen=True, slots=True)
class ReadChoices:
    stem: str
    choices: tuple[str, ...]
    # The row the last choice ends in.
    last_row: int


@dataclass(frozen=True, slots=True)
class _Piece:
    """The rows between two labels, or a part of them, without empty ones."""

    texts: tuple[str, ...]
    rows: tuple[int, ...]

    @property
    def text(self) -> str:
        return " ".join(" ".join(self.texts).split())


def read_choices(
    rows: Sequence[QuestionLine], *, stem_can_be_empty: bool
) -> ReadChoices | QuestionUnreadable:
    """The stem and the choices of a question. Only in a cloze text a number alone is a question."""

    run = choice_labels(rows)
    if run is None:
        return QuestionUnreadable.CHOICES_NOT_FOUND
    labels = {label.value: label for label in run}
    missing = [value for value in CHOICE_LABELS if value not in labels]
    stem, choices = _parts(rows, labels)
    if missing:
        split = _with_the_lost_label(rows, stem, choices, missing[0], stem_can_be_empty)
        if split is None:
            return QuestionUnreadable.CHOICE_WITHOUT_LABEL
        stem, choices = split
    if not stem.text and not stem_can_be_empty or _is_no_stem(stem):
        return QuestionUnreadable.STEM_NOT_FOUND
    last_choice = _last_choice(rows, choices)
    if last_choice is None:
        return QuestionUnreadable.END_OF_CHOICE_NOT_FOUND
    choices = {value: _without_a_reading_below(value, choices) for value in CHOICE_LABELS[:-1]}
    choices[CHOICE_LABELS[-1]] = last_choice
    label_row, last_row = min(choices[4].rows, default=0), max(choices[4].rows, default=0)
    if any(map(_is_a_fifth_choice, rows[label_row + 1 : last_row + 1 + LINES_OF_A_WRAPPED_CHOICE])):
        return QuestionUnreadable.MORE_THAN_FOUR_CHOICES
    texts = tuple(choices[value].text for value in CHOICE_LABELS)
    has_columns = len({label.row for label in run}) < len(run)
    if has_columns and _FIFTH_IN_COLUMNS.search(matching_text(texts[-1])):
        return QuestionUnreadable.MORE_THAN_FOUR_CHOICES
    if _can_hold_a_page_number(rows[: last_row + 1], choices) or (
        _can_have_lost_its_number(rows[last_row], texts)
    ):
        return QuestionUnreadable.PAGE_NUMBER_NOT_CERTAIN
    labels_are_sure = all(label.is_sure for label in run)
    if not all(_is_usable(choice, labels_are_sure) for choice in choices.values()):
        return QuestionUnreadable.CHOICE_NOT_USABLE
    return ReadChoices(stem.text, texts, last_row)


def _is_a_fifth_choice(row: QuestionLine) -> bool:
    number = leading_number(matching_text(row.line.text))
    return number is not None and number.value == 5 and not number.can_be_text


def _can_hold_a_page_number(rows: Sequence[QuestionLine], choices: Mapping[int, _Piece]) -> bool:
    """Whether one of the lines is text or the number of its page, and nothing tells which. It is
    a choice where it is all there is behind a label, and another choice is a number as well."""

    numbers = {
        choice.rows[0]
        for choice in choices.values()
        if len(choice.rows) == 1 and re.fullmatch(r"\d+(?:[.．]\d+)?", choice.text)
    }
    return any(
        row.line.can_be_page_number and (index not in numbers or len(numbers) < 2)
        for index, row in enumerate(rows)
    )


def _can_have_lost_its_number(last_row: QuestionLine, choices: Sequence[str]) -> bool:
    """Whether the number below the last choice can be its end, though it was taken for that of
    the page: the page has nothing else there, and the other choices end in a number."""

    line = last_row.line
    below = line.page.text[line.offset + len(line.text) :].strip()
    *others, last = (choice[-1:].isdecimal() for choice in choices)
    return below.isdecimal() and all(others) and not last


def last_row_of_a_choice(rows: Sequence[QuestionLine], row: int) -> int | None:
    """Where the paragraph of a choice that starts in this row ends; None where nothing shows it."""

    for index in range(row, min(row + LINES_OF_A_WRAPPED_CHOICE, len(rows))):
        if rows[index].is_short or ends_with_a_full_stop(rows[index].text):
            return index
    return None


def _parts(
    rows: Sequence[QuestionLine], labels: Mapping[int, ChoiceLabel]
) -> tuple[_Piece, dict[int, _Piece]]:
    """The text before the first label, and behind each."""

    ordered = sorted(labels.values(), key=lambda label: (label.row, label.start))
    ends = [*((label.row, label.start) for label in ordered[1:]), (len(rows), 0)]
    choices = {
        label.value: _piece(rows, (label.row, label.end), end)
        for label, end in zip(ordered, ends, strict=True)
    }
    return _piece(rows, (0, 0), (ordered[0].row, ordered[0].start)), choices


def _piece(rows: Sequence[QuestionLine], start: tuple[int, int], end: tuple[int, int]) -> _Piece:
    texts: list[str] = []
    indices: list[int] = []
    for index in range(start[0], min(end[0] + 1, len(rows))):
        text = rows[index].text
        text = text[start[1] if index == start[0] else 0 : end[1] if index == end[0] else None]
        if text.strip():
            texts.append(text)
            indices.append(index)
    return _Piece(tuple(texts), tuple(indices))


def _with_the_lost_label(
    rows: Sequence[QuestionLine],
    stem: _Piece,
    choices: dict[int, _Piece],
    lost: int,
    stem_can_be_empty: bool,
) -> tuple[_Piece, dict[int, _Piece]] | None:
    """Finds the choice whose label was lost: it is the last paragraph before the next label."""

    before = stem if lost == 1 else choices[lost - 1]
    if lost == 1:
        split = _last_paragraph(rows, before, stem_can_be_empty)
    else:
        split = _two_paragraphs(rows, before)
    if split is None:
        return None
    first, second = split
    others = [choices[value].text for value in choices if value not in (lost, lost - 1)]
    if not _is_like(second.text, others):
        return None
    if lost == 1:
        return first, {**choices, 1: second}
    return stem, {**choices, lost - 1: first, lost: second}


def _last_paragraph(
    rows: Sequence[QuestionLine], piece: _Piece, can_be_all: bool
) -> tuple[_Piece, _Piece] | None:
    for cut in range(len(piece.rows) - 1, 0, -1):
        if _ends_a_paragraph(rows, piece, cut - 1):
            return _cut(piece, cut)
    return _cut(piece, 0) if can_be_all and piece.rows else None


def _two_paragraphs(rows: Sequence[QuestionLine], piece: _Piece) -> tuple[_Piece, _Piece] | None:
    cuts = [cut for cut in range(1, len(piece.rows)) if _ends_a_paragraph(rows, piece, cut - 1)]
    return _cut(piece, cuts[0]) if len(cuts) == 1 else None


def _cut(piece: _Piece, at: int) -> tuple[_Piece, _Piece]:
    return (
        _Piece(piece.texts[:at], piece.rows[:at]),
        _Piece(piece.texts[at:], piece.rows[at:]),
    )


def _ends_a_paragraph(rows: Sequence[QuestionLine], piece: _Piece, index: int) -> bool:
    text = piece.texts[index]
    following = piece.texts[index + 1] if index + 1 < len(piece.texts) else ""
    if _CONTINUES.match(following):
        return False
    return ends_a_sentence(text) or rows[piece.rows[index]].is_short is True


def _is_like(text: str, others: Sequence[str]) -> bool:
    """Whether a text without a label can be a choice beside the others: a sentence among words,
    or a much longer text, belongs to the question."""

    if ends_with_a_full_stop(text) and not any(ends_with_a_full_stop(other) for other in others):
        return False
    return len(text) <= 3 * max(map(len, others)) + 6


def _without_a_reading_below(value: int, choices: Mapping[int, _Piece]) -> _Piece:
    """A choice above another one without a reading that recognition put on a line of its own.
    Nothing else can stand between them."""

    piece = choices[value]
    ending = _common_ending(choices, value)
    for index in range(len(piece.rows) - 1):
        text, following = piece.texts[index], piece.texts[index + 1]
        if is_open(text) or _CONTINUES.match(following):
            continue
        if _has_the_ending(text, ending) and _READING.fullmatch(following):
            return _cut(piece, index + 1)[0]
    return piece


def _last_choice(rows: Sequence[QuestionLine], choices: Mapping[int, _Piece]) -> _Piece | None:
    """The last choice without what is printed below it. It ends where the others show that it
    does, with the same characters, or with its paragraph. None where the next line can belong
    to it, but need not: one with a wrong end would mislead the learner."""

    piece = choices[CHOICE_LABELS[-1]]
    ending = _common_ending(choices, CHOICE_LABELS[-1])
    # Only a whole printed line can be a footer. A label beside it or a shared ending
    # identifies a page reference as the answer.
    if piece.rows and _FOOTER.fullmatch(rows[piece.rows[0]].text):
        if not _has_the_ending(piece.texts[0], ending):
            return None
    for index in range(len(piece.rows) - 1):
        text, below = piece.texts[index], piece.texts[index + 1 :]
        if _FOOTER.fullmatch(below[0]):
            # The choices can themselves refer to pages: "Turn to page 1 of 5", ...
            if _has_the_ending(below[0], ending) and goes_on_with_a_name(text):
                continue
            return None if is_open(text) else _cut(piece, index + 1)[0]
        if is_open(text) or _CONTINUES.match(below[0]):
            continue
        if _has_the_ending(text, ending) or _MARKER.fullmatch(matching_text(below[0])):
            return _cut(piece, index + 1)[0]
        if section := _SECTION.match(below[0]):
            # Another phrase ending in a preposition makes the break uncertain.
            names_section = goes_on_with_a_name(text)
            others = (choices[n].text for n in CHOICE_LABELS[:-1])
            if names_section and not any(map(goes_on_with_a_name, others)):
                continue
            # A dotted number can be a reference or a heading, even on a short line.
            if names_section or (section["subsection"] and not ends_a_sentence(text)):
                return None
            return _cut(piece, index + 1)[0]
        if not rows[piece.rows[index]].is_short:
            continue
        line = rows[piece.rows[index]].line.text
        if ends_a_sentence(text) or _starts_something_else(line, below):
            return _cut(piece, index + 1)[0]
        if not _goes_on(line, below, ending):
            is_whole = _has_room_left(text, below[0], choices) and _is_a_title(line, below)
            return _cut(piece, index + 1)[0] if is_whole else None
    return piece


def _starts_something_else(line: str, below: Sequence[str]) -> bool:
    """Whether the text below a line that is not full is another one: the next passage, another
    list, or a line with more text than the one above it has room for."""

    following = matching_text(below[0])
    if _MARKER.match(following) or _PART_OF_THE_EXAM.match(following):
        return True
    numbers = [leading_number(matching_text(text)) for text in below[:LINES_OF_A_WRAPPED_CHOICE]]
    if numbers[0] is not None and not numbers[0].can_be_text:
        values = [number.value for number in numbers if number is not None]
        if values[0] == len(CHOICE_LABELS) + 1 or values[:2] == [1, 2]:
            return True
    return not _can_be_wrapped(line, below[0])


def _goes_on(line: str, below: Sequence[str], ending: str) -> bool:
    """Whether the next line belongs to the choice for certain: it opens as no other text does,
    or the choice then ends like the others."""

    if _REST_OF_A_SENTENCE.fullmatch(below[0]) or _GOES_ON_IN_SMALL_LETTERS.match(below[0]):
        return True
    for following in below[:LINES_OF_A_WRAPPED_CHOICE]:
        if not _can_be_wrapped(line, following):
            return False
        if _has_the_ending(following, ending):
            return True
        line = following
    return False


def _has_room_left(text: str, following: str, choices: Mapping[int, _Piece]) -> bool:
    """Whether another choice has a line so long that the next word would have had its place on
    this one, too. Beside its page alone a line can be short because the choices are narrow."""

    others = [line for value in CHOICE_LABELS[:-1] for line in choices[value].texts]
    return max(map(printed_width, others), default=0) > _width_when_full(text, following)


def _is_a_title(line: str, below: Sequence[str]) -> bool:
    """Whether a short line with a paragraph below it stands under the choice: a paragraph has
    lines with more text than either of the two."""

    if len(below) < 2 or _READING.fullmatch(below[0]) or ends_a_sentence(below[0]):
        return False
    if can_go_on(line):
        return False
    if _OPENS_A_NOTE_OR_A_LIST.match(below[1]):
        return False
    return not any(_can_be_wrapped(above, below[1]) for above in (line, below[0]))


def _can_be_wrapped(line: str, following: str) -> bool:
    """Whether a line can be full, when this is the text it goes on with."""

    return printed_width(following) <= _width_when_full(line, following)


def _width_when_full(line: str, following: str) -> int:
    """How wide the column is at most, when a line goes on with this text. A word moves to the
    next line as a whole."""

    word = re.match(r"[!-~]*", following.strip())
    room = max(_ROOM_LEFT_IN_A_FULL_LINE, printed_width(word[0]) if word else 0)
    return printed_width(line) + room


def _has_the_ending(text: str, ending: str) -> bool:
    return bool(ending) and "".join(text.split()).endswith(ending)


def _common_ending(choices: Mapping[int, _Piece], value: int) -> str:
    """The last characters that all choices but this one have: a full stop that they have nowhere
    else, or at least two characters."""

    compact = ["".join(choices[other].text.split()) for other in choices if other != value]
    if all(text.endswith("。") and text.count("。") == 1 for text in compact):
        return "。"
    ending = commonprefix([text[::-1] for text in compact])[::-1]
    return ending if len(ending) >= 2 else ""


def _is_no_stem(stem: _Piece) -> bool:
    """The names on a form, a listening question, or the text of another question."""

    text = matching_text(stem.text)
    return (
        _FORM.match(text) is not None
        or _LISTENING_IN_A_LINE.search(text) is not None
        or _has_choices_inside(text)
        or has_lettered_choices(stem.texts, in_a_choice=False)
    )


def _has_choices_inside(text: str) -> bool:
    expected = 1
    for label in inline_labels(text, 0):
        expected += label.value == expected
    return expected > CHOICE_LABELS[-1]


def _is_usable(choice: _Piece, labels_are_sure: bool) -> bool:
    text = choice.text
    if not text or len(text) > _MAX_CHOICE_CHARS:
        return False
    matching = matching_text(text)
    if (
        _FIRST_CHOICE_AGAIN.search(matching)
        or has_lettered_choices(choice.texts, in_a_choice=True)
        or _has_choices_inside(matching)
    ):
        # The text of another question stands here: its number was lost, or was taken for a label.
        return False
    # Digits alone can be an answer, but behind an unsure label they are part of the text.
    return labels_are_sure or any(character.isalpha() for character in text)
