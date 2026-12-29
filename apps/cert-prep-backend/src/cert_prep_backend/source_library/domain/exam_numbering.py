"""Which numbers at the start of a line are the numbers of questions.

A choice label, a date in a table and a number in a text stand at the start of a line, too. The
sequence of numbers counts that explains the most choices: each number has its choices before the
next, and the numbers follow each other. Recognition can lose a few in between.
"""

from __future__ import annotations

from bisect import bisect_left, bisect_right
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, replace
import re

from .exam_choice_labels import ChoiceLabels, ChoicesBelow, QuestionLine, is_listening_row
from .exam_choices import last_row_of_a_choice
from .exam_labels import (
    CHOICE_LABELS,
    LeadingNumber,
    leading_number,
    matching_text,
    number_before_a_quantity,
)

_NUMBERS_LOST_TOGETHER = 5

# What a number is worth: with four labelled choices below it, with three, and with less. A
# damaged question only counts between others.
_WORTH_BY_LABELS = {4: 1.0, 3: 0.9}
_DAMAGED = 0.1
# A number and choices without a stem: a blank of a cloze text, or a choice.
_WITHOUT_A_STEM = 0.5
# Another number stands between it and the choices.
_ANOTHER_IS_NEARER = -0.2
# It is the label of a choice, above the choices of a question that lost its number and stem.
_IS_A_CHOICE = -1.0
_CAN_BE_A_CHOICE = -0.3
_FAR_FROM_THE_CHOICES = -0.2
# It counts something: "82年で".
_CAN_BE_TEXT = -0.3
# What it costs when the next number is not the next one: some lost, a new list, any other.
_LOST_BETWEEN = -0.1
_STARTS_OVER = -0.5
_OTHER_NUMBER = -0.9
# A sequence worth less has no question that is one for certain.
_ENOUGH = 0.3

_INSTRUCTS = re.compile(r"(?:選|えら)[びひ]なさい")


@dataclass(frozen=True, slots=True)
class NumberedStart:
    """A line that can open a question."""

    row: int
    number: LeadingNumber
    worth: float
    # The last row that the labels of its choices take; its own row without certain choices.
    last_row: int
    has_choices: bool = True
    # Its number is the label of a choice, too.
    can_be_a_choice: bool = False


def numbered_questions(
    rows: Sequence[QuestionLine], last_number: int | None, *, has_passages: bool = False
) -> list[NumberedStart]:
    """The starts of the questions in these rows. `last_number` is the question before them. The
    passages of a group can have numbers, too: "(2)"."""

    runs = ChoiceLabels(rows)
    starts = [
        start
        for start in _possible_starts(rows, runs)
        if not (has_passages and start.number.is_enclosed)
    ]
    chosen = _best_sequence(starts, last_number)
    chosen = _with_whole_numbers(chosen, last_number)
    lost = _LostNumbers(rows, runs, starts, last_number, has_passages)
    return _damaged_before(chosen, starts, last_number) + [
        start
        for before, behind in zip([None, *chosen], [*chosen, None], strict=True)
        for start in [
            *lost.between(before, behind),
            *([behind] if behind is not None else []),
        ]
    ]


def _best_sequence(starts: Sequence[NumberedStart], last_number: int | None) -> list[NumberedStart]:
    following = _SequencesBehind()
    next_of: dict[int, int | None] = {}
    best: tuple[float, int | None] = (_ENOUGH, None)
    # From the back: each start takes the best sequence that can follow its choices.
    for index in range(len(starts) - 1, -1, -1):
        rest, next_of[index] = following.best_after(starts[index])
        total = starts[index].worth + rest
        following.add(index, starts[index], total)
        total += _worth_as_the_first(starts[index].number.value, last_number)
        # Of equal sequences the one counts that begins next to the choices.
        if starts[index].has_choices and total > best[0]:
            best = (total, index)
    chosen: list[NumberedStart] = []
    current = best[1]
    while current is not None:
        chosen.append(starts[current])
        current = next_of[current]
    return chosen


def _damaged_before(
    chosen: Sequence[NumberedStart], starts: Sequence[NumberedStart], last_number: int | None
) -> list[NumberedStart]:
    """The questions right before the first certain one, whose choices are not certain."""

    damaged: list[NumberedStart] = []
    for start in reversed(starts):
        first = damaged[0] if damaged else chosen[0] if chosen else None
        if first is None or start.row >= first.row or start.has_choices:
            continue
        number = start.number.value
        if number == first.number.value - 1 and number > (last_number or 0):
            damaged.insert(0, start)
    return damaged


def _with_whole_numbers(
    chosen: Sequence[NumberedStart], last_number: int | None
) -> list[NumberedStart]:
    """The starts, with the next number where only its first digit was read: "6" below 61. A 1, or
    a 6 above a 7, starts another list."""

    whole: list[NumberedStart] = []
    last = last_number
    for start, following in zip(chosen, [*chosen[1:], None], strict=False):
        number = start.number.value
        is_a_list = number == 1 or following is not None and following.number.value == number + 1
        if last is not None and not is_a_list and _is_the_first_digit_of(number, last + 1):
            start = replace(start, number=replace(start.number, value=last + 1))
        whole.append(start)
        last = start.number.value
    return whole


def _is_the_first_digit_of(digit: int, number: int) -> bool:
    return number > 9 and str(digit) == str(number)[0]


class _LostNumbers:
    """The questions between two others whose numbers were lost in recognition, or the last digit
    of them: "5" for 52. They are certain where there are as many choices as missing numbers."""

    def __init__(
        self,
        rows: Sequence[QuestionLine],
        runs: ChoiceLabels,
        starts: Sequence[NumberedStart],
        last_number: int | None,
        has_passages: bool,
    ) -> None:
        self._rows = rows
        self._runs = runs
        self._starts = starts
        self._last_number = last_number
        self._has_passages = has_passages

    def between(
        self, before: NumberedStart | None, behind: NumberedStart | None
    ) -> Iterator[NumberedStart]:
        last = (self._last_number or 0) if before is None else before.number.value
        choice = None if before is None else before.last_row
        end = len(self._rows) if behind is None else behind.row
        choices = self._runs.between(0 if choice is None else choice + 1, end)
        if behind is not None and len(choices) != behind.number.value - last - 1:
            return
        for number, (first_label, last_label) in enumerate(choices, last + 1):
            start = self._with_its_first_digit(number, choice, first_label)
            if start is None and behind is None:
                return
            if start is None and not self._has_passages:
                start = self._below_the_choice(number, choice, first_label)
            if start is not None:
                yield replace(start, last_row=last_label)
            choice = last_label

    def _with_its_first_digit(
        self, number: int, choice: int | None, label: int
    ) -> NumberedStart | None:
        for start in reversed(self._starts):
            is_between = (-1 if choice is None else choice) < start.row < label
            if not is_between or not start.has_choices or start.can_be_a_choice:
                continue
            if _is_the_first_digit_of(start.number.value, number):
                return replace(start, number=replace(start.number, value=number))
        return None

    def _below_the_choice(
        self, number: int, choice: int | None, label: int
    ) -> NumberedStart | None:
        """Without a number a question starts where the choices above it end. In a group with
        passages the next one can stand there."""

        end = -1 if choice is None else last_row_of_a_choice(self._rows, choice)
        if end is None or end + 1 >= label:
            return None
        return NumberedStart(end + 1, LeadingNumber(number, 0), _DAMAGED, label)


def _worth_as_the_first(number: int, last_number: int | None) -> float:
    if last_number is None:
        return 0.2 if number == 1 else 0.0
    if 0 < number - last_number <= 1 + _NUMBERS_LOST_TOGETHER:
        return _LOST_BETWEEN * (number - last_number - 1)
    return _STARTS_OVER if number == 1 else _OTHER_NUMBER


def _possible_starts(rows: Sequence[QuestionLine], runs: ChoiceLabels) -> Iterator[NumberedStart]:
    # The numbers at the start of a line that are no choice labels, with their rows.
    numbers = [
        (index, number.value)
        for index, row in enumerate(rows)
        if (number := leading_number(matching_text(row.line.text))) is not None
        and number.value not in CHOICE_LABELS
        and not number.can_be_text
    ]
    for index, row in enumerate(rows):
        text = matching_text(row.line.text)
        number = leading_number(text)
        if number is None or is_listening_row(text) or _INSTRUCTS.search(text):
            continue
        for candidate in (number, number_before_a_quantity(text)):
            if candidate is None:
                continue
            run = runs.below(index, candidate.end)
            # A label without a question below it is a choice for certain.
            if run is not None and (run.has_room or not run.is_below_a_choice):
                yield _start(run, index, candidate, numbers)


def _start(
    run: ChoicesBelow, index: int, number: LeadingNumber, numbers: Sequence[tuple[int, int]]
) -> NumberedStart:
    """The line as the start of a question, with what its number is worth."""

    behind = bisect_right(numbers, index, key=lambda item: item[0])
    nearer = numbers[behind : bisect_left(numbers, run.first_row, key=lambda item: item[0])]
    until_the_last = numbers[behind : bisect_left(numbers, run.last_row, key=lambda item: item[0])]
    # Choices below the next number belong to that one.
    is_of_the_next = number.value + 1 in (value for _, value in until_the_last)
    if run.labels not in _WORTH_BY_LABELS or is_of_the_next:
        return NumberedStart(index, number, _DAMAGED, index, has_choices=False)
    worth = _WORTH_BY_LABELS[run.labels] if run.has_room else _WITHOUT_A_STEM
    worth += _ANOTHER_IS_NEARER if nearer else 0.0
    if run.is_below_a_label:
        worth += _IS_A_CHOICE if run.is_below_a_choice else _CAN_BE_A_CHOICE
    worth += _FAR_FROM_THE_CHOICES if run.is_far else 0.0
    worth += _CAN_BE_TEXT if number.can_be_text else 0.0
    return NumberedStart(index, number, worth, run.last_row, can_be_a_choice=run.is_below_a_choice)


class _SequencesBehind:
    """The best sequences of numbers behind a place, by the number they start with."""

    def __init__(self) -> None:
        # From the back to the front, only those better than all behind them: where they start
        # (negative, so that it goes up), what they are worth, and their first start.
        self._by_number: dict[int, list[tuple[int, float, int]]] = {}
        # Only questions with choices can start over or leave out more than a few numbers.
        self._ones: list[tuple[int, float, int]] = []
        self._any: list[tuple[int, float, int]] = []

    def add(self, index: int, start: NumberedStart, total: float) -> None:
        lists = [self._by_number.setdefault(start.number.value, [])]
        if start.has_choices:
            lists.append(self._any)
            if start.number.value == 1:
                lists.append(self._ones)
        for rows in lists:
            if not rows or total > rows[-1][1]:
                rows.append((-start.row, total, index))

    def best_after(self, start: NumberedStart) -> tuple[float, int | None]:
        number = start.number.value
        options = [
            (_LOST_BETWEEN * lost, self._by_number.get(number + 1 + lost, []))
            for lost in range(_NUMBERS_LOST_TOGETHER + 1)
        ]
        options += [(_STARTS_OVER, self._ones), (_OTHER_NUMBER, self._any)]
        best: tuple[float, int | None] = (0.0, None)
        for cost, rows in options:
            count = bisect_right(rows, -start.last_row - 1, key=lambda item: item[0])
            if count and rows[count - 1][1] + cost > best[0]:
                best = (rows[count - 1][1] + cost, rows[count - 1][2])
        return best
