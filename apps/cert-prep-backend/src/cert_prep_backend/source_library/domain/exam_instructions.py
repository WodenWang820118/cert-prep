"""Where the groups of an exam start, and which lines of a group are its instruction."""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from itertools import islice
import re

from .exam_choice_labels import is_listening_row
from .exam_labels import inline_labels, leading_number, matching_text
from .exam_pages import ExamLine, with_ascii_digits

ONE = "1IⅠl|"
_HEADING = re.compile(
    # "問題1を解く" is the text of a choice that goes on here.
    rf"\s*(?:[問間]題\s*(?P<number>[0-9{ONE}]{{1,3}})(?![0-9個点人目]|つ(?!ぎ)|\s*(?:[をがはにともへ]|で(?!は)))"
    # Recognition can lose the number or take it for other signs, and take 問 for 間.
    r"|[問間]題\s*+[^\w\s。、]{0,3}\s*+(?=(?:次|つぎ|右|左|下)の|$)|(?i:mondai)\s*(?P<romaji>\d{1,3}))"
)
_OTHER_PART = re.compile(r"\s*+(?:第.{1,4})?\s*+(?:聴解|聽解|問題用紙|解答用紙|(?i:listening))\s*")
INSTRUCTION_END = re.compile(
    r"(?:(?:選|え\s*ら)\s*(?:[びひ]\s*な\s*さ\s*い|[んむ]\s*で\s*く\s*だ\s*さ\s*い)"
    r"|(?:答|こ\s*た)\s*え\s*(?:な\s*さ\s*い|て\s*く\s*だ\s*さ\s*い))\s*[。．.]?"
    # What the questions of the group count, as in "(2*5)".
    r"(?:\s*[（(]\s*\d+\s*[*＊×]\s*\d+\s*[）)])?"
    r"|(?i:choose)[^.。]{0,200}[.。]"
)
_NUMBERED_LINE = re.compile(r"(?m)^\s*[（(]?\d")
_CHARS_AT_THE_TOP = 200
_INSTRUCTION_LINES = 8
_OPENING_LINES = 3
_ABOUT_A_PASSAGE = re.compile(r"文章|を読ん|ページ|(?i:passage)")
_ABOUT_LISTENING = re.compile(r"聞い|聞き")


@dataclass(frozen=True, slots=True)
class ExamGroup:
    """The lines below one instruction. The text above the first one has no heading."""

    heading: ExamLine | None
    number: str
    instruction: str
    body: list[ExamLine]
    # Its questions are heard, and only the choices are printed.
    is_about_listening: bool = False

    def is_about_a_passage(self) -> bool:
        return _ABOUT_A_PASSAGE.search(self.instruction) is not None


def exam_groups(lines: Sequence[ExamLine]) -> Iterator[ExamGroup]:
    """The groups in order. What follows the name of another part of the exam is in none, up to
    the next instruction."""

    headings = [index for index, line in enumerate(lines) if opens_a_group(line)]
    before = lines[: headings[0]] if headings else lines
    if before:
        yield ExamGroup(None, "", "", list(before))
    for index, end in zip(headings, [*headings[1:], len(lines)], strict=False):
        heading = _HEADING.match(lines[index].matching_text())
        if heading is None:
            continue
        instruction, body = _instruction_and_body(lines[index:end])
        number = heading["number"] or heading["romaji"] or "unnumbered"
        # Without its end the instruction is only the first line.
        opening = instruction + "".join(line.text for line in lines[index:end][:_OPENING_LINES])
        yield ExamGroup(
            lines[index],
            with_ones(number),
            instruction,
            body,
            _ABOUT_LISTENING.search(
                instruction if INSTRUCTION_END.search(instruction) else opening
            )
            is not None,
        )


def opens_a_group(line: ExamLine) -> bool:
    """Whether a new instruction starts here, or another part of the exam."""

    return _HEADING.match(line.matching_text()) is not None or _opens_another_part(line)


def _opens_another_part(line: ExamLine) -> bool:
    """A name such as 聴解 at the top of a page, among others. Below a number it can be the text
    of a choice."""

    if line.offset > _CHARS_AT_THE_TOP or _OTHER_PART.fullmatch(line.text) is None:
        return False
    return _NUMBERED_LINE.search(with_ascii_digits(line.page.text[: line.offset])) is None


def with_ones(number: str) -> str:
    return re.sub(rf"[{ONE}]", "1", number)


def _instruction_and_body(lines: Sequence[ExamLine]) -> tuple[str, list[ExamLine]]:
    lines_of_the_head = _first_question(lines[:_INSTRUCTION_LINES])
    head = "\n".join(line.text for line in lines[:lines_of_the_head])
    end = INSTRUCTION_END.search(head)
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


def _first_question(lines: Sequence[ExamLine]) -> int:
    """The first line that is a question: the next number at the start of a line, or behind its
    own on the same line, is the label 1. Its text can ask to choose, too, but is no instruction."""

    question: int | None = None
    for index, line in enumerate(lines):
        text = matching_text(line.text)
        number = leading_number(text) if index and not is_listening_row(text) else None
        # The instruction can go on with "4から一つ", and "(1)" is the number of a passage.
        if number is None or number.is_enclosed or text.startswith("か", number.end):
            continue
        if number.value == 1 and question is not None:
            return question
        labels = islice(inline_labels(text, number.end), 2)
        if [label.value for label in labels] == [1, 2]:
            return index
        question = index
    return len(lines)
