"""The text of an exam that prints questions about the order of words.

Such a question is a sentence with a row of blanks for its choices and a star on one of them; the
answer is the choice at the star. Its instruction names the star, so the pages tell which
questions are of this kind also when text recognition loses the star of a question.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
import re

from .exam_instructions import INSTRUCTION_END, opens_a_group
from .exam_pages import ExamLine, ExamPage, page_runs, printed_lines

_ASKS_FOR_THE_STAR = re.compile(
    r"[★☆]\s*(?:印\s*)?(?:の\s*(?:ところ|所|場所|位置|部分)\s*)?に\s*(?:は\s*い|入|い\s*れ|当)"
    rf"[^★☆]{{0,80}}?(?:{INSTRUCTION_END.pattern})"
)


def order_question_texts(pages: Sequence[ExamPage]) -> dict[int, str]:
    """By page, what stands below an instruction that asks for the choice at the star, up to the
    next instruction. It can go on over pages."""

    lines_by_page = printed_lines(pages, keeps_rare_readings=True)
    texts: defaultdict[int, list[str]] = defaultdict(list)
    for run in page_runs(pages):
        lines = [line for page in run for line in lines_by_page[page]]
        for line, text in _below_the_instruction(lines):
            if line.page.page_number is not None:
                texts[line.page.page_number].append(text)
    return {page_number: "\n".join(parts) for page_number, parts in texts.items()}


def lines_below_the_star_instruction(pages: Sequence[ExamPage]) -> tuple[ExamLine, ...]:
    """The lines below an instruction that asks for the choice at the star, up to the next
    instruction. A question can go on over a page. The same lines as `order_question_texts`."""

    lines_by_page = printed_lines(pages, keeps_rare_readings=True)
    found: list[ExamLine] = []
    for run in page_runs(pages):
        lines = [line for page in run for line in lines_by_page[page]]
        found.extend(line for line, _text in _below_the_instruction(lines))
    return tuple(found)


def _below_the_instruction(lines: Sequence[ExamLine]) -> list[tuple[ExamLine, str]]:
    """The lines, or the end of one, that stand below such an instruction."""

    text = "".join(f"{line.text}\n" for line in lines)
    starts = [match.end() for match in _ASKS_FOR_THE_STAR.finditer(text)]
    if not starts:
        return []
    own = [match.span() for match in _ASKS_FOR_THE_STAR.finditer(text)]
    ends = [
        match.start()
        for match in INSTRUCTION_END.finditer(text)
        if not any(start <= match.start() < end for start, end in own)
    ]
    offset = 0
    offsets = []
    for line in lines:
        offsets.append(offset)
        if opens_a_group(line):
            ends.append(offset)
        offset += len(line.text) + 1
    ends = sorted([*ends, len(text)])
    below: list[tuple[ExamLine, str]] = []
    for start in starts:
        end = next(end for end in ends if end >= start)
        below += [
            (line, part)
            for line, offset in zip(lines, offsets, strict=True)
            if (part := line.text[max(start - offset, 0) : max(end - offset, 0)]).strip()
        ]
    return below
