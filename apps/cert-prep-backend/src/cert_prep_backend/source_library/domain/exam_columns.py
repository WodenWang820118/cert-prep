"""The choices of a cloze text that are printed in two columns, read one column after the other.

Recognition then gives "41", "1 …", "3 …", "42", "1 …", "3 …" and below the last number the right
column: "2 …", "4 …", "2 …", "4 …". Below each number some labels are missing, and the labels
below the last question are exactly these, in the same order. Only then is it certain which
choice belongs to which question; one label too many or too few, and there is none.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
import re

from .exam_choice_labels import QuestionLine
from .exam_labels import CHOICE_LABELS, leading_number, matching_text
from .exam_pages import with_ascii_digits


@dataclass(slots=True)
class ColumnQuestion:
    """A number that stands alone, with the choices that were found for it."""

    row: int
    number: int
    choices: dict[int, str] = field(default_factory=dict)

    def missing(self) -> list[int]:
        return [label for label in CHOICE_LABELS if label not in self.choices]


@dataclass(frozen=True, slots=True)
class _Choice:
    label: int
    text: str


def questions_in_columns(rows: Sequence[QuestionLine]) -> list[ColumnQuestion]:
    """The questions whose number stands for a blank of the text above, all with four choices;
    none if the choices do not fit."""

    questions = _numbers_alone(rows)
    if len(questions) < 2:
        return []
    for question, following in zip(questions, questions[1:], strict=False):
        found = _choices(rows[question.row + 1 : following.row])
        labels = [choice.label for choice in found]
        if not found or labels != sorted(set(labels)):
            return []
        question.choices = {choice.label: choice.text for choice in found}
    rest = _choices(rows[questions[-1].row + 1 :])
    fits = [count for count in range(1, len(rest) + 1) if _fits(questions, rest, count)]
    if len(fits) != 1 or fits[0] == len(rest):
        return []
    questions[-1].choices = {choice.label: choice.text for choice in rest[: fits[0]]}
    texts = iter(rest[fits[0] :])
    for question in questions:
        question.choices |= {label: next(texts).text for label in question.missing()}
    return questions


def _numbers_alone(rows: Sequence[QuestionLine]) -> list[ColumnQuestion]:
    """The last numbers in the rows that follow each other, each alone on its line. Each also
    stands for a blank in the text above."""

    times = Counter(
        number for row in rows for number in re.findall(r"\d+", with_ascii_digits(row.line.text))
    )
    found: list[ColumnQuestion] = []
    for index, row in enumerate(rows):
        number = leading_number(matching_text(row.line.text))
        if number is None or number.value in CHOICE_LABELS or row.line.text[number.end :].strip():
            continue
        if times[str(number.value)] < 2:
            continue
        if found and number.value != found[-1].number + 1:
            found = []
        found.append(ColumnQuestion(index, number.value))
    return found


def _choices(rows: Sequence[QuestionLine]) -> list[_Choice]:
    """The choices in these rows, in order. Above the others a first one can lack its label."""

    choices: list[_Choice] = []
    for index, row in enumerate(rows):
        number = leading_number(matching_text(row.line.text))
        if number is not None and number.value in CHOICE_LABELS and not number.can_be_text:
            choices.append(_Choice(number.value, row.line.text[number.end :].strip()))
        elif index == 0:
            choices.append(_Choice(1, row.line.text.strip()))
        else:
            last = choices.pop()
            choices.append(_Choice(last.label, f"{last.text} {row.line.text.strip()}".strip()))
    return choices


def _fits(questions: Sequence[ColumnQuestion], rest: Sequence[_Choice], count: int) -> bool:
    """Whether the first `count` choices are those of the last question, and the others the ones
    that all questions lack."""

    own = [choice.label for choice in rest[:count]]
    if own != sorted(set(own)):
        return False
    missing = [label for question in questions[:-1] for label in question.missing()]
    missing += [label for label in CHOICE_LABELS if label not in own]
    return missing == [choice.label for choice in rest[count:]] and all(
        choice.text for choice in rest
    )
