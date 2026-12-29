"""The labels of printed choices, found line by line.

The labels 1 to 4 lead the way. They stand on lines of their own, before the text of a choice, or
several on one line when the choices are printed in columns. A digit can also be text: what
decides is that the labels follow each other.
"""

from __future__ import annotations

from bisect import bisect_right
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from itertools import chain, islice
import re

from .exam_labels import CHOICE_LABELS, inline_labels, leading_number, matching_text
from .exam_pages import ExamLine

LINES_OF_A_WRAPPED_CHOICE = 3
_LABELS_NEEDED = 3
# A question can have a table of its own above the choices.
_LINES_OF_A_QUESTION_AT_MOST = 80
_LINES_OF_A_STEM = 15
# So many numbers without choices are no table, but a list.
_RUNS_OF_A_QUESTION = 10
# Not the line of a question that asks something: "1番 多いのはどれか。"
_LISTENING_ROW = re.compile(
    r"\s*(?:質問\s*)?(?:\d{1,2}\s*番(?:\s|$)(?!.*か[。？?]?\s*$)|番\s*$)"
)
_NOTE_OPENS = re.compile(r"[（(]\s*+(?:注\s*+)?$")


@dataclass(frozen=True, slots=True)
class QuestionLine:
    """A line of a question; its text starts behind the number of the question."""

    line: ExamLine
    start: int = 0
    # Shorter than the lines around it, so its paragraph ends here. None: nothing shows it.
    is_short: bool | None = None

    @property
    def text(self) -> str:
        return self.line.text[self.start :]


@dataclass(frozen=True, slots=True)
class ChoiceLabel:
    value: int
    row: int
    # Where the label and the text behind it start in the text of the row.
    start: int
    end: int
    # At the start of its line, and followed by nothing that it could count.
    is_sure: bool
    in_parenthesis: bool = False
    # Inside its line, with white space before it and nothing behind it that it could count.
    is_set_off: bool = False


def is_listening_row(text: str) -> bool:
    """Whether this is the number of a listening question, "3番": its text is not printed."""

    return _LISTENING_ROW.match(text) is not None


def choice_labels(rows: Sequence[QuestionLine]) -> list[ChoiceLabel] | None:
    """The labels of the first choices in these rows: three or four, in order. Choices that lost
    more labels before them mean that a question without a number stands there."""

    damaged = False
    runs = _runs(_labels(rows))
    for run in runs:
        if len(run) >= _LABELS_NEEDED:
            # Labels below two columns: the columns are those of several questions.
            is_columns = [label.value for label in run] == [1, 3, 2, 4]
            of_several = is_columns and next(runs, None) is not None
            return None if damaged or of_several else run
        damaged = damaged or sum(label.is_sure for label in run) >= 2
    return None


def _labels(rows: Sequence[QuestionLine]) -> Iterator[ChoiceLabel]:
    for index in range(len(rows)):
        yield from _labels_of_a_row(rows, index, rows[index].start)


def _labels_of_a_row(rows: Sequence[QuestionLine], index: int, start: int) -> Iterator[ChoiceLabel]:
    """The labels behind `start`, at places in the text behind it. Behind the number of a question
    no label opens the line."""

    text = matching_text(rows[index].line.text[start:])
    number = leading_number(text) if start == 0 else None
    behind = 0
    if number is not None and not _opens_a_note(rows, index):
        behind = number.end
        if number.value in CHOICE_LABELS:
            yield ChoiceLabel(
                number.value, index, 0, number.end, not number.can_be_text, number.in_parenthesis
            )
    for label in inline_labels(text, behind):
        yield ChoiceLabel(
            label.value,
            index,
            label.start,
            label.end,
            is_sure=False,
            is_set_off=label.set_off and not label.can_be_text,
        )


def _opens_a_note(rows: Sequence[QuestionLine], index: int) -> bool:
    """Of "（注1）" the line before has the first characters."""

    return index > 0 and _NOTE_OPENS.search(rows[index - 1].line.text) is not None


@dataclass(frozen=True, slots=True)
class ChoicesBelow:
    """The first choices below a line: how many have a label, and the rows of the first and the
    last label. One label alone, or labels out of order, are no choices and count as one."""

    labels: int
    first_row: int
    last_row: int
    # Whether there are lines for a stem and for a first choice that lost its label.
    has_room: bool = False
    # Whether they stand on the next page or below more lines than a stem has.
    is_far: bool = False
    # The line itself is a choice, or could be one: its number is the label of one.
    is_below_a_choice: bool = False
    is_below_a_label: bool = False


class ChoiceLabels:
    """The first choices below any row, for finding the numbers of the questions."""

    def __init__(self, rows: Sequence[QuestionLine]) -> None:
        self._rows = rows
        self._labels = [list(_labels_of_a_row(rows, index, 0)) for index in range(len(rows))]
        self._labelled = [index for index, labels in enumerate(self._labels) if labels]
        self._listening = [
            index
            for index, row in enumerate(rows)
            if is_listening_row(matching_text(row.line.text))
        ]
        # The rows that open with the label of a choice, with the last label of its question.
        self._choice_rows = {
            label.row: (run[-1].row, run[-1].start)
            for run in _runs(chain.from_iterable(self._labels))
            if len(run) >= _LABELS_NEEDED
            for label in run
            if label.is_sure
        }

    def below(self, index: int, start: int) -> ChoicesBelow | None:
        """The first choices behind `start` in this row; None without any label."""

        found = False
        labels = chain(_labels_of_a_row(self._rows, index, start), self._labels_behind(index))
        for run in islice(_runs(labels), _RUNS_OF_A_QUESTION):
            if len(run) >= _LABELS_NEEDED:
                lines = run[0].row - index + bool(run[0].start)
                lines += bool(self._rows[index].line.text[start:].strip())
                has_room = run[0].value == 1 or lines >= 3
                last = (run[-1].row, run[-1].start + (start if run[-1].row == index else 0))
                # With all four labels behind it the number is hardly one of them.
                has_all = len(run) == len(CHOICE_LABELS) and self._choice_rows.get(index) == last
                is_label = index in self._choice_rows
                return ChoicesBelow(
                    labels=len(run),
                    first_row=run[0].row,
                    last_row=run[-1].row,
                    has_room=has_room,
                    is_far=self._is_far(index, run[0].row),
                    is_below_a_choice=is_label and not has_all,
                    is_below_a_label=is_label,
                )
            found = found or any(label.is_sure for label in run)
            if sum(label.is_sure for label in run) >= 2:
                break
        if not found:
            return None
        return ChoicesBelow(1, index, index, is_below_a_choice=index in self._choice_rows)

    def between(self, start: int, end: int) -> list[tuple[int, int]]:
        """The rows of the first and the last label of all choices from one row to another."""

        labels = (label for row in range(start, end) for label in self._labels[row])
        return [(run[0].row, run[-1].row) for run in _runs(labels) if len(run) >= _LABELS_NEEDED]

    def _is_far(self, index: int, first_label: int) -> bool:
        return (
            first_label - index > _LINES_OF_A_STEM
            or self._rows[first_label].line.page is not self._rows[index].line.page
        )

    def _listening_row_behind(self, index: int) -> int:
        place = bisect_right(self._listening, index)
        return self._listening[place] if place < len(self._listening) else len(self._rows)

    def _labels_behind(self, index: int) -> Iterator[ChoiceLabel]:
        for place in range(bisect_right(self._labelled, index), len(self._labelled)):
            row = self._labelled[place]
            if row > index + _LINES_OF_A_QUESTION_AT_MOST or row > self._listening_row_behind(
                index
            ):
                return
            yield from self._labels[row]


def _runs(labels: Iterator[ChoiceLabel]) -> Iterator[list[ChoiceLabel]]:
    """The labels in rows that go up, and "1 3 2 4": two columns, read one after the other."""

    left: list[ChoiceLabel] = []
    for run in _rows_that_go_up(labels):
        values = [label.value for label in run if label.is_sure]
        if left and values == [2, 4]:
            yield left + run
            left = []
            continue
        if left:
            yield left
        left = run if values == [1, 3] and len(run) == 2 else []
        if not left:
            yield run
    if left:
        yield left


def _rows_that_go_up(labels: Iterator[ChoiceLabel]) -> Iterator[list[ChoiceLabel]]:
    """The labels in rows that go up. A digit inside a line only counts as the next label; where
    the same label then opens a line, the digit was text."""

    run: list[ChoiceLabel] = []
    for label in labels:
        last = run[-1].value if run else 0
        if not label.is_sure:
            if run and label.value == last and _is_clearer(label, run[-1]):
                run[-1] = label
            elif not run and label.value <= 2:
                run.append(label)
            elif run and label.value == last + 1 and _is_near(run, label):
                run.append(label)
            continue
        kept = _before(run, label)
        if kept is None:
            if run:
                yield run
            run = []
        else:
            run = kept
        run.append(label)
        if label.value == CHOICE_LABELS[-1]:
            yield run
            run = []
    if run:
        yield run


def _is_clearer(label: ChoiceLabel, other: ChoiceLabel) -> bool:
    """Of "合計２個を買う 2 三個" the second one is the label."""

    return label.row == other.row and label.is_set_off and not (other.is_sure or other.is_set_off)


def _is_near(run: list[ChoiceLabel], label: ChoiceLabel) -> bool:
    """Whether a digit that can be text follows the last label as the next one would: on the same
    line, or at the start of one of the next lines, once in a question."""

    if label.row == run[-1].row:
        return True
    return (
        label.start == 0
        and label.row - run[-1].row <= LINES_OF_A_WRAPPED_CHOICE
        and all(other.is_sure or other.start for other in run)
    )


def _before(run: list[ChoiceLabel], label: ChoiceLabel) -> list[ChoiceLabel] | None:
    """The run without the digits in text that this sure label shows to be none; None when it
    does not go on with this label. All labels are printed alike: "2" does not follow "(1)"."""

    value = label.value
    kept = list(run)
    if len(run) >= _LABELS_NEEDED and run[-1].value == CHOICE_LABELS[-1]:
        # All are there. The last one alone can be a digit in the text of the third.
        if value <= 2 or not all(other.is_sure for other in run[:-1]):
            return None
    while kept and kept[-1].value >= value and not kept[-1].is_sure:
        kept.pop()
    if not kept:
        return [] if value <= 2 else None
    if any(other.is_sure and other.in_parenthesis != label.in_parenthesis for other in kept):
        return None
    return kept if value - 2 <= kept[-1].value < value else None
