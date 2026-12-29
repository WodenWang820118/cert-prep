"""The lines of a source's exam pages in reading order, without what the page printing adds.

A running head, a page number or a section label at the edge of the page says nothing about the
text between them, and a passage that goes on over a page would otherwise have them inside.
Each is recognised by its repetition over the pages of the source, never by its words, so one
page alone loses nothing but a page number: one between dashes, or its own in the last line.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from itertools import groupby
import re
import unicodedata

from .exam_labels import CHOICE_LABELS, inline_labels, leading_number, matching_text
from .exam_line_ends import can_go_on, ends_a_sentence, is_open

_ASCII_DIGITS = str.maketrans("０１２３４５６７８９", "0123456789")
_DASHES = "-—―–一ー"
_PAGE_NUMBER = re.compile(rf"\s*+(?P<rule>[{_DASHES}]?)\s*+(?P<number>\d{{1,3}})\s*+(?P<end>[{_DASHES}]?)\s*+")
# What recognition leaves of a page number between dashes.
_DASH_ALONE = re.compile(rf"\s*[{_DASHES}]\s*")
# Text recognition reads the readings printed above kanji as lines of their own.
_READING_AID = re.compile(r"[ぁ-ゖー、，\s]{1,14}")
_INSTRUCTION = re.compile(r"\s*(?:問題|mondai)", re.IGNORECASE)
_SENTENCE = re.compile(r"[。？?.．]\s*$|か\s*$")
_LONG_HEAD = 8
_EDGE_LABEL = re.compile(r"[一-鿿]{2}(?:[·・]?[一-鿿]{2})?")
_LINES_THAT_CAN_HOLD_A_PAGE_NUMBER = 4
# Choices further below need not belong to the first line of the page.
_LINES_OF_A_STEM = 5
_PAGES_WITH_THE_SAME_LABEL = 3
# Fewer kana paragraphs in a source can be text.
_READING_AIDS_OF_A_SOURCE = 3


@dataclass(frozen=True, slots=True)
class ExamPage:
    # None for a time chunk, which is read alone.
    page_number: int | None
    chunk_index: int
    text: str


@dataclass(frozen=True, slots=True)
class ExamLine:
    page: ExamPage
    # Where the line starts in the text of its page.
    offset: int
    text: str
    # The last line with the number of its page, where it can also be text.
    can_be_page_number: bool = False

    def matching_text(self) -> str:
        """The line as patterns read it; the text itself stays as recognised."""

        return with_ascii_digits(self.text)


def with_ascii_digits(text: str) -> str:
    """The text for patterns: every character stays at its place."""

    return text.translate(_ASCII_DIGITS)


def printed_width(text: str) -> int:
    """How much room the text takes in its line, in half-width characters."""

    return sum(
        2 if unicodedata.east_asian_width(character) in "WFA" else 1 for character in text.strip()
    )


def page_runs(pages: Sequence[ExamPage]) -> Iterator[list[ExamPage]]:
    """The pages in runs without a missing page: over a gap no text is known to go on."""

    for _, run in groupby(
        enumerate(_in_order(pages)),
        key=lambda item: ((item[1].page_number or 0) - item[0], item[1].chunk_index - item[0]),
    ):
        yield [page for _, page in run]


def _in_order(pages: Sequence[ExamPage]) -> list[ExamPage]:
    return sorted(pages, key=lambda page: (page.page_number or 0, page.chunk_index))


def printed_lines(
    pages: Sequence[ExamPage], *, keeps_rare_readings: bool = False
) -> dict[ExamPage, list[ExamLine]]:
    """The lines of each page, in the order of the pages, without running heads, page numbers,
    labels at the edge and lines that only hold readings. In a source with one or two such lines
    they can be the text of a question."""

    lines = {page: _lines(page) for page in _in_order(pages)}
    if any(page.page_number is None for page in pages):
        return lines
    heads_by_page = _heads(lines)
    heads = Counter(heads_by_page.values())
    labels = Counter(
        label
        for page_lines in lines.values()
        for label in {_label(line) for line in page_lines}
        if label
    )
    number_distances = Counter(
        number - (page.page_number or 0) for page, page_lines in lines.items()
        for number in {int(match["number"]) for _, match in _page_numbers(page_lines)}
    )
    repeated_heads = {head for head in heads if _repeats(head, heads) and len(head) >= _LONG_HEAD}
    without_numbers = {
        page: _without_page_number(page, page_lines, number_distances)
        for page, page_lines in lines.items()
    }
    reading_aids = sum(
        is_aid for page_lines in without_numbers.values() for _, is_aid in _blocks(page_lines)
    )
    has_reading_aids = reading_aids >= _READING_AIDS_OF_A_SOURCE or not keeps_rare_readings
    printed: dict[ExamPage, list[ExamLine]] = {}
    heads_seen: set[str] = set()
    for page, page_lines in lines.items():
        head = heads_by_page[page]
        # The first page with a head keeps it: it can name a new part of the exam.
        head_line = page_lines[0] if head in heads_seen and _repeats(head, heads) else None
        heads_seen.add(head)
        kept = [
            line
            for line in without_numbers[page]
            if not _repeats(_label(line), labels)
            and line is not head_line
            # With two columns recognition can put the head between them.
            and not (line is not page_lines[0] and _words(line.text) in repeated_heads)
        ]
        printed[page] = _without_reading_aids(kept) if has_reading_aids else kept
    return printed


def _lines(page: ExamPage) -> list[ExamLine]:
    lines = []
    offset = 0
    for text in page.text.splitlines(keepends=True):
        lines.append(ExamLine(page=page, offset=offset, text=text.rstrip("\r\n")))
        offset += len(text)
    return lines


def _label(line: ExamLine) -> str:
    """The name of a part of the exam that stands alone at the edge of the page."""

    text = line.text.strip()
    return re.sub(r"[·・]", "", text) if _EDGE_LABEL.fullmatch(text) else ""


def _heads(lines: Mapping[ExamPage, Sequence[ExamLine]]) -> dict[ExamPage, str]:
    """The head of each page. A line some lines above choices opens a question, unless the same
    words are the head of another page: then the end of a question can stand below them."""

    heads = {page: _head(page_lines, _LINES_OF_A_STEM) for page, page_lines in lines.items()}
    known = set(heads.values())
    for page, page_lines in lines.items():
        head = _head(page_lines, 1)
        if head in known:
            heads[page] = head
    return heads


def _head(lines: Sequence[ExamLine], lines_of_a_stem: int) -> str:
    """The words of the first line: its numbers change from page to page, and text recognition
    takes a Roman one for a letter. An instruction, a question or a choice is no head, though the
    same one can stand on top of two pages."""

    if not lines or _INSTRUCTION.match(lines[0].text) or _SENTENCE.search(lines[0].text):
        return ""
    return "" if _is_numbered_text(lines, lines_of_a_stem) else _words(lines[0].text)


def _is_numbered_text(lines: Sequence[ExamLine], lines_of_a_stem: int) -> bool:
    """Whether the first line opens a question whose first choice is the next number, or a choice
    above the next label or question. A head can have a number, too: that of the page."""

    first = leading_number(matching_text(lines[0].text))
    if first is None:
        return False
    numbers = (leading_number(matching_text(line.text)) for line in lines[1 : lines_of_a_stem + 1])
    second = next((number.value for number in numbers if number and not number.can_be_text), None)
    return second == CHOICE_LABELS[0] or (
        first.value in CHOICE_LABELS and second == first.value + 1
    )


def _words(text: str) -> str:
    return re.sub(r"[\W\d_IⅠl]", "", text)


def _repeats(name: str, names: Counter[str]) -> bool:
    return bool(name) and names[name] >= (2 if len(name) >= 4 else _PAGES_WITH_THE_SAME_LABEL)


def _page_numbers(lines: Sequence[ExamLine]) -> list[tuple[ExamLine, re.Match[str]]]:
    last_lines = [line for line in lines if line.text.strip()][-_LINES_THAT_CAN_HOLD_A_PAGE_NUMBER:]
    return [
        (line, match)
        for line in last_lines
        if (match := _PAGE_NUMBER.fullmatch(line.matching_text())) is not None
    ]


def _without_page_number(
    page: ExamPage, lines: list[ExamLine], number_distances: Counter[int]
) -> list[ExamLine]:
    """Without the number that runs with the pages of the file, or stands between dashes. A dash
    before it alone can be a minus sign; the one behind it can be on a line of its own."""

    end = len(lines)
    while end > 1 and (not lines[end - 1].text.strip() or _DASH_ALONE.fullmatch(lines[end - 1].text)):
        end -= 1
    has_a_dash_below = any(line.text.strip() for line in lines[end:])
    lines = lines[:end]
    for line, match in reversed(_page_numbers(lines)):
        runs_with_the_pages = (
            number_distances[int(match["number"]) - (page.page_number or 0)] >= 2
        )
        is_between_dashes = match["rule"] and match["end"]
        if runs_with_the_pages or is_between_dashes or (has_a_dash_below and line is lines[-1]):
            return [other for other in lines if other is not line]
    if any(count >= 2 for count in number_distances.values()):
        return lines
    return _without_the_number_of_the_page_itself(page, lines)


def _without_the_number_of_the_page_itself(page: ExamPage, lines: list[ExamLine]) -> list[ExamLine]:
    """Without a last line that is the number of this page, where the numbers of the source show
    no run. It is marked instead where it can be text: the learner would see a damaged choice."""

    last = _PAGE_NUMBER.fullmatch(lines[-1].matching_text()) if lines else None
    if last is None or last["rule"] or last["end"] or int(last["number"]) != page.page_number:
        return lines
    above = [line for line in lines[:-1] if line.text.strip()]
    if _can_be_the_next_label(int(last["number"]), above) or _can_go_on_below(above, lines[-1]):
        return [*lines[:-1], replace(lines[-1], can_be_page_number=True)]
    return lines[:-1]


def _can_be_the_next_label(number: int, above: Sequence[ExamLine]) -> bool:
    """Whether the number can be the label of a choice whose text was lost. It is none below
    choices in columns: all four labels in one line, or two and two."""

    labels_of_lines = [_labels(line) for line in above[-2:]]
    if labels_of_lines[-1:] == [[*CHOICE_LABELS]] or labels_of_lines == [[1, 2], [3, 4]]:
        return False
    numbers = (leading_number(matching_text(line.text)) for line in reversed(above))
    labels = (found.value for found in numbers if found and found.value in CHOICE_LABELS)
    return number in CHOICE_LABELS and next(labels, None) == number - 1


def _labels(line: ExamLine) -> list[int]:
    text = matching_text(line.text)
    first = leading_number(text)
    if first is None:
        return []
    others = inline_labels(text, first.end)
    return [first.value, *(label.value for label in others if not label.can_be_text)]


def _can_go_on_below(above: Sequence[ExamLine], number: ExamLine) -> bool:
    """Whether the number can belong to the text above it: a label has nothing beside it, the
    words ask for another one, or the page does not show that the line had room for it."""

    if not above:
        return False
    if _is_a_label_alone(above):
        return True
    text = above[-1].text
    if ends_a_sentence(text):
        return False
    room_needed = printed_width(text) + 1 + printed_width(number.text)
    has_room = max(printed_width(line.text) for line in above) >= room_needed
    return is_open(text) or can_go_on(text) or not has_room


def _is_a_label_alone(lines: Sequence[ExamLine]) -> bool:
    """Whether the last line is the label of a choice whose text stands below it. Below such a
    label a number is the text."""

    is_label = False
    for line in lines:
        text = matching_text(line.text)
        number = leading_number(text)
        is_label = (
            number is not None
            and not is_label
            and number.value in CHOICE_LABELS
            and not text[number.end :].strip()
        )
    return is_label


def _without_reading_aids(lines: list[ExamLine]) -> list[ExamLine]:
    """Without the blocks after a blank line that hold only readings: the text before and after
    them belongs together. Other blank lines stay, one each."""

    kept: list[ExamLine] = []
    blank: ExamLine | None = None
    continues = False
    for block, is_aid in _blocks(lines):
        if not block[0].text.strip():
            blank = block[0]
        elif is_aid:
            continues = True
        else:
            if kept and blank is not None and not continues:
                kept.append(blank)
            kept.extend(block)
            blank, continues = None, False
    return kept


def _blocks(lines: Sequence[ExamLine]) -> Iterator[tuple[list[ExamLine], bool]]:
    """The lines between blank ones, and the blank ones, and whether a block holds readings."""

    is_below_a_blank = False
    for is_blank, group in groupby(lines, key=lambda line: not line.text.strip()):
        block = list(group)
        yield block, is_below_a_blank and all(_READING_AID.fullmatch(line.text) for line in block)
        is_below_a_blank = is_blank
