"""The passage each reading question of a source is about, taken from the text of its pages.

A booklet prints one instruction for a group ("問題10 次の文章を読んで…"), then the passage, then
the questions; or several short passages in turn, "(1)" to "(4)", each with its own questions.
A passage can start or go on on an earlier page, so this reads the pages of a source together,
while the question parser (`exam_content`) keeps reading them one by one.

What is recognised with certainty: the instruction, a marker "(2)" at the start of the group or
below a question, and the questions, whose numbers follow each other and have choices below them.
The passage is what stands between an instruction or a marker and the next question. Where one of
these was lost, the questions get no passage and say why: the passage of another group would
mislead the learner.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, replace
from enum import StrEnum
import re

from .exam_content import question_group_key
from .exam_pages import ExamLine, ExamPage, page_runs, printed_lines, with_ascii_digits
from .exam_question_starts import (
    CHOICE_LABELS,
    QuestionStart,
    leading_number,
    question_starts,
)

# More text than this is a group whose questions were not found, not a passage.
MAX_PASSAGE_CHARS = 6_000
# Less text than this between a marker and a question is what recognition left of a passage.
MIN_PASSAGE_CHARS = 50

_ONE = "1IⅠl|"
_HEADING = re.compile(
    rf"\s*(?:[問間]題\s*(?P<number>[0-9{_ONE}]{{1,3}})(?![0-9個点人目]|つ(?!ぎ))"
    # Recognition can lose the number or take it for other signs, and take 問 for 間.
    r"|[問間]題\s*[^\w\s。、]{0,3}\s*(?=(?:次|つぎ|右|左|下)の|$)|(?i:mondai)\s*(?P<romaji>\d{1,3}))"
)
_OTHER_PART = re.compile(r"\s*+(?:第.{1,4})?\s*+(?:聴解|聽解|問題用紙|解答用紙|(?i:listening))\s*")
_INSTRUCTION_END = re.compile(
    r"(?:選\s*び\s*な\s*さ\s*い|選\s*ん\s*で\s*く\s*だ\s*さ\s*い|答\s*え\s*な\s*さ\s*い)\s*[。．.]?"
    # What the questions of the group count, as in "(2*5)".
    r"(?:\s*[（(]\s*\d+\s*[*＊×]\s*\d+\s*[）)])?"
    r"|(?i:choose)[^.。]{0,200}[.。]"
)
_INSTRUCTION_LINES = 8
_ABOUT_A_PASSAGE = re.compile(r"文章|を読ん|ページ|(?i:passage)")
_ABOUT_LISTENING = re.compile(r"聞い|聞き")
_ON_ANOTHER_PAGE = re.compile(r"ページ")
_SEVERAL_PASSAGES = re.compile(rf"(?<![0-9])[{_ONE}]\s*+[）)]?\s*+から\s*[（(]?\s*[2-9]")
_MARKER = re.compile(rf"\s*[（(]\s*(?P<number>[0-9{_ONE}]{{1,2}})\s*[）)]\s*(?P<text>.*)")
_MARKERS_LOST_IN_A_ROW = 2
# A choice goes on over at most this many lines; with more text below it a passage began there.
_LINES_OF_A_WRAPPED_CHOICE = 3
# A question whose number was lost has about this many lines.
_LINES_OF_A_QUESTION = 8
# A line this close to the longest one of its page is full, so its sentence may go on.
_FULL_LINE = 0.85


class PassageMissing(StrEnum):
    """Why a question of a passage group has no passage."""

    TEXT_MISSING = "text_missing"
    BOUNDARY_LOST = "boundary_lost"
    TOO_LONG = "too_long"


@dataclass(frozen=True, slots=True)
class Passage:
    text: str
    # The pages it is printed on.
    pages: frozenset[int]


@dataclass(frozen=True, slots=True)
class PassageQuestion:
    """A question of a passage group, with its text from its number to the next question."""

    page_number: int
    question_number: int
    text: str
    # The questions with the same key and a passage are about the same one.
    group_key: str
    instruction: str
    passage: Passage | None
    missing: PassageMissing | None


@dataclass(frozen=True, slots=True)
class ExamPassages:
    questions: tuple[PassageQuestion, ...] = ()
    # Where a passage, or the instruction of a passage group, starts: no choice goes past it.
    starts: tuple[ExamLine, ...] = ()
    # What is printed below the last text of a page that has such questions.
    page_ends: tuple[ExamLine, ...] = ()

    def missing_counts(self) -> dict[str, int]:
        counts = Counter(question.missing.value for question in self.questions if question.missing)
        return dict(sorted(counts.items()))


@dataclass(frozen=True, slots=True)
class _Group:
    heading: ExamLine
    number: str
    instruction: str
    body: list[ExamLine]


@dataclass(frozen=True, slots=True)
class _Segment:
    """The part of a group about one passage: from its marker to the next, or the whole group."""

    start: int
    end: int
    # None in a group with one passage.
    passage_number: int | None = None
    marker: ExamLine | None = None


def read_exam_passages(pages: Sequence[ExamPage]) -> ExamPassages:
    lines_by_page = printed_lines(pages)
    questions: list[PassageQuestion] = []
    starts: list[ExamLine] = []
    groups_with_number: Counter[tuple[int, str]] = Counter()
    for run in page_runs(pages):
        last_number: int | None = None
        run_lines = [line for page in run for line in lines_by_page[page.page_number]]
        for group in _passage_groups(run_lines):
            place = (group.heading.page.page_number, group.number)
            groups_with_number[place] += 1
            if groups_with_number[place] > 1:
                # Recognition lost the numbers of both, or took one for the other.
                group = replace(group, number=f"{group.number}-{groups_with_number[place]}")
            reader = _GroupReader(group, last_number)
            questions += reader.questions()
            starts += reader.passage_starts()
            last_number = reader.last_number
    pages_with_questions = {question.page_number for question in questions}
    page_ends = [
        _print_below_the_text(page, lines_by_page[page.page_number])
        for page in pages
        if page.page_number in pages_with_questions
    ]
    return ExamPassages(
        questions=tuple(questions),
        starts=tuple(starts),
        page_ends=tuple(end for end in page_ends if end is not None),
    )


def _print_below_the_text(page: ExamPage, lines: Sequence[ExamLine]) -> ExamLine | None:
    if not lines:
        return None
    text_end = lines[-1].offset + len(lines[-1].text)
    below = page.text[text_end:]
    if not below.strip():
        return None
    return ExamLine(page, text_end + len(below) - len(below.lstrip()), below.strip())


def _passage_groups(lines: Sequence[ExamLine]) -> Iterator[_Group]:
    headings = [
        index
        for index, line in enumerate(lines)
        if _HEADING.match(line.matching_text()) or _OTHER_PART.fullmatch(line.text)
    ]
    for index, end in zip(headings, [*headings[1:], len(lines)], strict=False):
        heading = _HEADING.match(lines[index].matching_text())
        if heading is None:
            continue
        instruction, body = _instruction_and_body(lines[index:end])
        if _ABOUT_A_PASSAGE.search(instruction) and not _ABOUT_LISTENING.search(instruction):
            number = heading["number"] or heading["romaji"] or "unnumbered"
            yield _Group(lines[index], _with_ones(number), instruction, body)


def _instruction_and_body(lines: Sequence[ExamLine]) -> tuple[str, list[ExamLine]]:
    head = "\n".join(line.text for line in lines[:_INSTRUCTION_LINES])
    end = _INSTRUCTION_END.search(head)
    if end is None:
        return " ".join(lines[0].text.split()), list(lines[1:])
    last = head.count("\n", 0, end.end())
    column = end.end() - (head.rfind("\n", 0, end.end()) + 1)
    last_line = lines[last]
    body = list(lines[last + 1 :])
    while body and not body[0].text.strip():
        del body[0]
    if last_line.text[column:].strip():
        body.insert(0, ExamLine(last_line.page, last_line.offset + column, last_line.text[column:]))
    return " ".join(head[: end.end()].split()), body


def _with_ones(number: str) -> str:
    return re.sub(rf"[{_ONE}]", "1", number)


class _GroupReader:
    """The questions of one group, and the passage of each."""

    def __init__(self, group: _Group, last_number: int | None) -> None:
        self._group = group
        self._body = group.body
        self._last_number_before = last_number
        self._questions = question_starts(group.body, last_number)
        self._segments = self._read_segments()
        self._notice_start = self._start_of_a_notice_after_the_questions()

    @property
    def last_number(self) -> int | None:
        return self._questions[-1].number if self._questions else self._last_number_before

    def passage_starts(self) -> list[ExamLine]:
        starts = [segment.marker for segment in self._segments if segment.marker is not None]
        if self._notice_start is not None:
            starts.append(self._body[self._notice_start])
        return [self._group.heading, *starts]

    def questions(self) -> list[PassageQuestion]:
        found: list[PassageQuestion] = []
        previous = self._last_number_before
        for segment in self._segments:
            starts = [q for q in self._questions if segment.start <= q.index < segment.end]
            if not starts:
                continue
            passage, missing = self._passage(segment, starts[0], previous)
            for start, following in zip(starts, [*starts[1:], None], strict=True):
                end = self._question_end(segment, following)
                found.append(self._question(segment, start, end, (passage, missing)))
                if following is not None and self._has_a_passage_between(start, following):
                    passage, missing = None, PassageMissing.BOUNDARY_LOST
            previous = starts[-1].number
        return found

    def _question(
        self,
        segment: _Segment,
        start: QuestionStart,
        end: int,
        passage: tuple[Passage | None, PassageMissing | None],
    ) -> PassageQuestion:
        page = self._group.heading.page
        group_key = question_group_key(page.page_number, page.chunk_index, self._group.number)
        if segment.passage_number is not None and passage[1] is not PassageMissing.BOUNDARY_LOST:
            group_key = f"{group_key}:passage-{segment.passage_number}"
        return PassageQuestion(
            page_number=self._body[start.index].page.page_number,
            question_number=start.number,
            text="\n".join(line.text for line in self._body[start.index : end]),
            group_key=group_key,
            instruction=self._group.instruction,
            passage=passage[0],
            missing=passage[1],
        )

    def _question_end(self, segment: _Segment, following: QuestionStart | None) -> int:
        if following is not None:
            return following.index
        return segment.end if self._notice_start is None else self._notice_start

    def _read_segments(self) -> list[_Segment]:
        first = _MARKER.fullmatch(self._body[0].matching_text()) if self._body else None
        instruction = with_ascii_digits(self._group.instruction)
        has_several = _SEVERAL_PASSAGES.search(instruction) is not None
        if not has_several and (first is None or first["text"]):
            return [_Segment(0, len(self._body))]
        markers = self._markers()
        segments = [
            _Segment(index, end, number, self._body[index])
            for (index, number), end in zip(
                markers, [*(index for index, _ in markers[1:]), len(self._body)], strict=False
            )
        ]
        if not markers or markers[0][1] > 1:
            # The marker of the first passage was lost, but the passage starts the group.
            segments.insert(0, _Segment(0, markers[0][0] if markers else len(self._body), 1))
        return segments

    def _markers(self) -> list[tuple[int, int]]:
        """The line and the number of each marker. A passage has such lines too, so one counts
        only at the start of the group or below a question about the passage before. Below a
        damaged question a marker needs only one choice above it, unless it can be a list: that
        has text behind the number."""

        markers: list[tuple[int, int]] = []
        for index, line in enumerate(self._body):
            match = _MARKER.fullmatch(line.matching_text())
            if match is None:
                continue
            number = int(_with_ones(match["number"]))
            last_index, last = markers[-1] if markers else (-1, 0)
            follows = last < number <= last + 1 + _MARKERS_LOST_IN_A_ROW
            is_below_a_question = _has_choices if match["text"] else _has_a_choice_label
            if follows and (index == 0 or is_below_a_question(self._body[last_index + 1 : index])):
                markers.append((index, number))
        return markers

    def _passage(
        self, segment: _Segment, first: QuestionStart, previous: int | None
    ) -> tuple[Passage | None, PassageMissing | None]:
        lines = self._body[segment.start : first.index]
        if self._notice_start is not None:
            lines = self._body[self._notice_start :]
        elif previous is not None and first.number > previous + 1 and _has_a_choice_label(lines[1:]):
            # The number of a question was lost, so its text would count for the passage.
            return None, PassageMissing.BOUNDARY_LOST
        elif segment.passage_number is not None and any(
            (marker := _MARKER.fullmatch(line.matching_text())) and not marker["text"]
            for line in lines[1:]
        ):
            # A number of the text, or the marker of this passage below a lost question.
            return None, PassageMissing.BOUNDARY_LOST
        text = "\n".join(line.text.rstrip() for line in lines).strip()
        marker = None if segment.marker is None else _MARKER.match(with_ascii_digits(text))
        if marker is not None:
            text = text[marker.start("text") :].strip()
        if _length(text) < MIN_PASSAGE_CHARS:
            return None, PassageMissing.TEXT_MISSING
        if len(text) > MAX_PASSAGE_CHARS:
            return None, PassageMissing.TOO_LONG
        return Passage(text, frozenset(line.page.page_number for line in lines)), None

    def _has_a_passage_between(self, start: QuestionStart, following: QuestionStart) -> bool:
        """Whether more text follows the choices of a question than wrapped choices and questions
        without a number have: then a marker or an instruction was lost there."""

        last_choice, label = self._last_choice(start, following.index)
        below = [
            line for line in self._body[last_choice + 1 : following.index] if line.text.strip()
        ]
        lost_choices = CHOICE_LABELS[-1] - label
        lost_questions = following.number - start.number - 1
        return len(below) > (
            _LINES_OF_A_WRAPPED_CHOICE * (1 + lost_choices) + _LINES_OF_A_QUESTION * lost_questions
        )

    def _last_choice(self, start: QuestionStart, end: int) -> tuple[int, int]:
        """The line and the label of the last choice of a question. The choices are the first
        labels that follow each other closely; one of them can be lost, and one number alone
        can be a date in a table above them."""

        run: list[tuple[int, int]] = []
        for index in range(start.index + 1, end):
            label = leading_number(self._body[index])
            is_near = not run or index - run[-1][0] <= 2 * _LINES_OF_A_WRAPPED_CHOICE
            if len(run) >= 2 and (not is_near or run[-1][1] == CHOICE_LABELS[-1]):
                break
            if label not in CHOICE_LABELS:
                continue
            run = [*run, (index, label)] if run and is_near and label > run[-1][1] else [(index, label)]
        return run[-1] if run else (start.index, 0)

    def _start_of_a_notice_after_the_questions(self) -> int | None:
        """The notice or table on "the page on the right" can stand after its questions."""

        if not self._questions or not _ON_ANOTHER_PAGE.search(self._group.instruction):
            return None
        before = "".join(line.text for line in self._body[: self._questions[0].index])
        if _length(before) >= MIN_PASSAGE_CHARS:
            return None
        last_choice, _ = self._last_choice(self._questions[-1], len(self._body))
        start = self._end_of_choices(last_choice)
        return start if start < len(self._body) else None

    def _end_of_choices(self, last_choice: int) -> int:
        page = self._body[last_choice].page
        page_end = last_choice + 1
        while page_end < len(self._body) and self._body[page_end].page is page:
            page_end += 1
        if page_end - last_choice - 1 <= _LINES_OF_A_WRAPPED_CHOICE:
            return page_end
        full_line = _FULL_LINE * max(len(line.text) for line in self._body if line.page is page)
        end = last_choice + 1
        while end < page_end:
            line = self._body[end - 1].text.rstrip()
            if len(line) < full_line or line.endswith("。"):
                break
            end += 1
        return end


def _has_choices(lines: Sequence[ExamLine]) -> bool:
    """Whether choices 2, 3 and 4 follow each other here; a longer list goes on with 5."""

    numbers = [number for line in lines if (number := leading_number(line)) is not None]
    return any(
        numbers[index : index + 3] == [2, 3, 4] and numbers[index + 3 : index + 4] != [5]
        for index in range(len(numbers))
    )


def _has_a_choice_label(lines: Sequence[ExamLine]) -> bool:
    return any(leading_number(line) in CHOICE_LABELS for line in lines)


def _length(text: str) -> int:
    return len("".join(text.split()))
