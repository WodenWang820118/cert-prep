"""Which lines of a passage group open a question.

The question parser needs a stem and all four choices in order. Here the start alone counts, so a
question whose choice label was lost, or whose choices are printed in two columns, still ends the
passage above it.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
import re

from .exam_pages import ExamLine

CHOICE_LABELS = (1, 2, 3, 4)
# A number is not a time, a range, a date, a price or a telephone number.
_LEADING_NUMBER = re.compile(r"\s*+[（(]?\s*+(?P<number>\d{1,3})(?!\s*[\d:：~〜～/,，\-])")
_QUESTIONS_LOST_IN_A_ROW = 2
# A question can have a table of its own above the choices.
_LINES_OF_A_QUESTION_AT_MOST = 80


@dataclass(frozen=True, slots=True)
class QuestionStart:
    """A line that opens a question: its place among the lines, and its number."""

    index: int
    number: int


def leading_number(line: ExamLine) -> int | None:
    match = _LEADING_NUMBER.match(line.matching_text())
    return None if match is None else int(match["number"])


def question_starts(
    lines: Sequence[ExamLine], last_number: int | None
) -> list[QuestionStart]:
    """The longest row of numbers that follow each other, each with choices before the next; a
    number in the text of a passage has none. Between rows of the same length the one counts that
    goes on from the last question before these lines, then the one next to the choices."""

    numbers = [leading_number(line) for line in lines]
    # The best row that ends with each number, with its score.
    rows: dict[int, tuple[float, list[QuestionStart]]] = {}
    for index, number in enumerate(numbers):
        if number is None or not _has_choices_below(
            numbers[index + 1 : index + 1 + _LINES_OF_A_QUESTION_AT_MOST], number
        ):
            continue
        start = QuestionStart(index, number)
        best = (1.5 if last_number is not None and number == last_number + 1 else 1.0, [start])
        for lost in range(_QUESTIONS_LOST_IN_A_ROW + 1):
            score, row = rows.get(number - 1 - lost, (0.0, []))
            if row and score + 1 - 0.1 * lost > best[0] and _has_a_choice(
                numbers[row[-1].index + 1 : index]
            ):
                best = (score + 1 - 0.1 * lost, [*row, start])
        # Of two lines with the same number the later one stands next to the choices.
        if number not in rows or best[0] >= rows[number][0]:
            rows[number] = best
    return max(rows.values(), key=lambda row: (row[0], row[1][-1].index), default=(0.0, []))[1]


def _has_choices_below(following: Sequence[int | None], number: int) -> bool:
    below = [label for label in following if label is not None]
    if number in CHOICE_LABELS:
        # Below the stem of question 2 stands choice 1; below choice 2 stands choice 3.
        return below[:1] == [1]
    until_next = below[: below.index(number + 1)] if number + 1 in below else below
    return _has_a_choice(until_next)


def _has_a_choice(numbers: Sequence[int | None]) -> bool:
    return any(number in CHOICE_LABELS for number in numbers)
