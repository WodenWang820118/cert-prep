"""The questions of an exam source: number, stem and four choices, read from all its pages.

The lines of the pages are read together, without what the page printing adds, so a question can
go on over a page. A question starts at a line with a number. Numbers follow each other and each
has choices before the next one; that tells the number of a question from a choice label and from
a number in the text. What is not certain gives no question: it is counted by its reason.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
import re
import unicodedata

from .exam_choice_labels import QuestionLine
from .exam_choices import QuestionUnreadable, read_choices
from .exam_columns import ColumnQuestion, questions_in_columns
from .exam_instructions import ExamGroup, exam_groups
from .exam_labels import CHOICE_LABELS, leading_number, matching_text
from .exam_numbering import NumberedStart, numbered_questions
from .exam_pages import ExamLine, ExamPage, page_runs, printed_lines, with_ascii_digits

# The width of a line, in half-width characters, from which a page shows where lines are full.
_MEASURABLE_WIDTH = 40
# A line this close to the longest one of its page is full, so its sentence may go on.
_FULL_LINE = 0.85
# A longer gap between two numbers is another list, not lost questions.
_QUESTIONS_LOST_AT_MOST = 10


@dataclass(frozen=True, slots=True)
class ExamQuestion:
    """A question whose number, stem and choices are certain."""

    page: ExamPage
    number: int
    # Where it starts in the text of its page.
    offset: int
    stem: str
    choices: tuple[str, ...]
    # Its text in the source, over a page too.
    excerpt: str


@dataclass(frozen=True, slots=True)
class ExamQuestions:
    questions: tuple[ExamQuestion, ...] = ()
    # Numbers of questions that gave none, by reason.
    unreadable: tuple[tuple[str, int], ...] = ()


def read_exam_questions(pages: Sequence[ExamPage]) -> ExamQuestions:
    lines_by_page = printed_lines(pages, keeps_rare_readings=True)
    questions: list[ExamQuestion] = []
    unreadable: Counter[str] = Counter()
    for run in page_runs(pages):
        last_number: int | None = None
        lines = [line for page in run for line in lines_by_page[page.page_number]]
        full_widths = {
            page.page_number: _full_width(lines_by_page[page.page_number]) for page in run
        }
        for group in exam_groups(list(_unfolded(lines))):
            if group.is_about_listening:
                continue
            reader = _GroupReader(group, full_widths, last_number)
            questions += reader.questions
            unreadable += reader.unreadable
            last_number = reader.last_number
    return ExamQuestions(tuple(questions), tuple(sorted(unreadable.items())))


def _full_width(lines: Sequence[ExamLine]) -> float | None:
    widest = max((_width(line.text) for line in lines), default=0)
    return _FULL_LINE * widest if widest >= _MEASURABLE_WIDTH else None


def _width(text: str) -> int:
    return sum(
        2 if unicodedata.east_asian_width(character) in "WFA" else 1 for character in text.strip()
    )


class _GroupReader:
    """The questions below one instruction."""

    def __init__(
        self, group: ExamGroup, full_widths: dict[int | None, float | None], last_number: int | None
    ) -> None:
        self._rows = [_row(line, full_widths) for line in group.body if line.text.strip()]
        self.questions: list[ExamQuestion] = []
        self.unreadable: Counter[str] = Counter()
        self.last_number = last_number
        in_columns = questions_in_columns(self._rows) if group.is_about_a_passage() else []
        if in_columns:
            self._add_questions_in_columns(in_columns)
            return
        starts = numbered_questions(
            self._rows, last_number, has_passages=group.is_about_a_passage()
        )
        is_cloze = self._is_a_cloze_text(group.instruction, starts)
        if starts:
            self._count_lost_numbers(last_number, starts[0])
        for start, following in zip(starts, [*starts[1:], None], strict=False):
            end = len(self._rows) if following is None else following.row
            self._read(start, self._before_the_next_number(start, end), is_cloze)
            if following is not None:
                self._count_lost_numbers(start.number.value, following)
            self.last_number = start.number.value

    def _before_the_next_number(self, start: NumberedStart, end: int) -> int:
        """Where the question ends at the latest: the next number can also be below its choices
        when nothing certain belongs to it."""

        for index in range(start.last_row + 1, end):
            number = leading_number(matching_text(self._rows[index].line.text))
            if number is not None and number.value == start.number.value + 1:
                if not number.can_be_text and number.value not in CHOICE_LABELS:
                    return index
        return end

    def _add_questions_in_columns(self, questions: Sequence[ColumnQuestion]) -> None:
        lines = [row.line for row in self._rows[questions[0].row :]]
        for question in questions:
            line = self._rows[question.row].line
            self.questions.append(
                ExamQuestion(
                    page=line.page,
                    number=question.number,
                    offset=line.offset,
                    stem=str(question.number),
                    choices=tuple(question.choices[label] for label in CHOICE_LABELS),
                    excerpt=_excerpt([row for row in lines if row.page is line.page]),
                )
            )
        self.last_number = questions[-1].number

    def _count_lost_numbers(self, before: int | None, start: NumberedStart) -> None:
        lost = 0 if before is None else start.number.value - before - 1
        if 0 < lost <= _QUESTIONS_LOST_AT_MOST:
            self.unreadable["number_not_found"] += lost

    def _read(self, start: NumberedStart, end: int, is_cloze: bool) -> None:
        opening = self._rows[start.row]
        number = start.number.value
        rows = [
            QuestionLine(opening.line, start.number.end, opening.is_short),
            *self._rows[start.row + 1 : end],
        ]
        read = read_choices(rows, stem_can_be_empty=is_cloze)
        if isinstance(read, QuestionUnreadable):
            self.unreadable[read.value] += 1
            return
        self.questions.append(
            ExamQuestion(
                page=opening.line.page,
                number=number,
                offset=opening.line.offset,
                # Recognition can leave a part of the number before the stem.
                stem=read.stem.lstrip("」』）)、。 ") or str(number),
                choices=read.choices,
                excerpt=_excerpt([row.line for row in rows[: read.last_row + 1]]),
            )
        )

    def _is_a_cloze_text(self, instruction: str, starts: Sequence[NumberedStart]) -> bool:
        """Whether the numbers of the questions stand for blanks in the text above them. Then the
        number is all there is of a question besides its choices."""

        first = next((start.row for start in starts if start.has_choices), 0)
        above = "\n".join([instruction, *(row.line.text for row in self._rows[:first])])
        numbers = set(re.findall(r"\d+", with_ascii_digits(above)))
        return (
            sum(str(start.number.value) in numbers for start in starts if start.number.value > 4)
            >= 2
        )


def _row(line: ExamLine, full_widths: dict[int | None, float | None]) -> QuestionLine:
    full_width = full_widths[line.page.page_number]
    if full_width is None or not _ends_with_its_line(line):
        return QuestionLine(line)
    return QuestionLine(line, is_short=_width(line.text) < full_width)


def _ends_with_its_line(line: ExamLine) -> bool:
    end = line.offset + len(line.text)
    return line.page.text[end : end + 1] in ("", "\r", "\n")


def _excerpt(lines: Sequence[ExamLine]) -> str:
    """The text of the source from the first to the last of these lines."""

    parts: list[str] = []
    first = lines[0]
    for line, following in zip(lines, [*lines[1:], None], strict=True):
        if following is None or following.page is not line.page:
            parts.append(first.page.text[first.offset : line.offset + len(line.text)])
            first = following or first
    return "\n".join(part.strip() for part in parts)


_SET_OFF_NUMBER = r"(?<!\S)(?P<number>\d{1,3})(?:[.．](?!\d))?(?=\s)"
_HEADING_IN_LINE = r"(?<=\s)(?:問題|(?i:mondai))\s*\d{1,3}(?=\s)"
_BOUNDARY_IN_LINE = re.compile(rf"{_SET_OFF_NUMBER}|{_HEADING_IN_LINE}")


def _unfolded(lines: Sequence[ExamLine]) -> Iterator[ExamLine]:
    """A text without line breaks as lines: behind the four choices of a question on one line, the
    next number or instruction starts a new one."""

    for line in lines:
        start = 0
        expected = 1
        for match in _BOUNDARY_IN_LINE.finditer(matching_text(line.text)):
            number = match["number"]
            if expected == 5:
                yield ExamLine(line.page, line.offset + start, line.text[start : match.start()])
                start = match.start()
                expected = 1
            elif number is not None and int(number) == expected:
                expected += 1
        yield ExamLine(line.page, line.offset + start, line.text[start:])
