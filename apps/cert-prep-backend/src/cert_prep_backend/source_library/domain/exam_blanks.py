"""The blank lines a paper prints, written into the two kinds of questions that need them.

Text recognition returns the words and not the lines of the blanks. A line is a blank only in a
question about the order of words, or in a question whose choices are the letters A to D.
Elsewhere it can be a rule of a table or a separator above a footnote, and writing it would
invent a blank the paper does not ask the learner to fill.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise
import re
import statistics
import unicodedata

from .exam_order_questions import lines_below_the_star_instruction
from .exam_pages import ExamPage

_BLANK = "____"
_STAR = "★"
# Recognition may read either form; both mean the star of the question was not lost.
_READ_STARS = "★☆"
_LOW_LINE = "_＿"
# A low line this close to the place is the blank itself, already in the text.
_BESIDE_THE_PLACE = 2
# Lines of one question whose heights differ by less than this are one row.
_ONE_ROW = 0.4
# A recognised line stands on the row of a mark when its bottom is this close to it.
_ON_THE_LINE = 0.45
# Three printed lines farther apart than this are more than one question.
_ONE_QUESTION = 3
# A row of blanks with no words of its own joins the line above, at most this far.
_HEIGHTS_ABOVE = 3
# The star was read when it stands in a line this far above or below the three lines.
_STAR_ABOVE = 1.3
_STAR_BELOW = 2.3
# Text on the same row cuts a gap when its bottom is this close to the gap.
_CUTS_THE_GAP = 0.5
# B, C and D must stand within this many lines of the line that opens with A.
_LETTERS_WITHIN = 8
# The words of a fill-in question are at most this many lines. More is a passage or a table.
_QUESTION_WITHIN = 8

_QUESTION_NUMBER = re.compile(r"\d{1,3}\s*[.)、]")
_CHOICE_A = re.compile(r"\(?A[).]")
_OTHER_LETTERS = tuple(re.compile(rf"\(?{letter}[).]") for letter in "BCD")
_NUMBERED_CHOICE = re.compile(r"[1-4](?!\d)")


@dataclass(frozen=True, slots=True)
class PrintedLine:
    """A line the paper prints that text recognition did not write.

    `box_index` and `offset` name the recognised line and the place between its characters.
    Both are absent when the line stands in a row of its own.
    """

    left: float
    right: float
    y: float
    box_index: int | None
    offset: int | None


@dataclass(frozen=True, slots=True)
class RecognizedLine:
    """One line text recognition wrote, and the box around it."""

    text: str
    left: float
    right: float
    top: float
    bottom: float


@dataclass(frozen=True, slots=True)
class LinedPage:
    """A page of a source: the lines recognition wrote, and the lines it left unwritten."""

    page_number: int
    lines: tuple[RecognizedLine, ...]
    printed_lines: tuple[PrintedLine, ...]


@dataclass(frozen=True, slots=True)
class _Mark:
    left: float
    right: float
    y: float
    text: str
    box_index: int | None = None
    offset: int | None = None


@dataclass(frozen=True, slots=True)
class _Gap:
    """A free stretch. A wider one is the likelier place for a star that was not read."""

    width: float
    y: float
    left: float
    right: float


@dataclass(frozen=True, slots=True)
class _Measure:
    """How tall a line of the question is, and how wide one of its three blanks is."""

    height: float
    length: float


def line_texts_with_blanks(pages: Sequence[LinedPage]) -> dict[int, tuple[str, ...]]:
    """For each page whose lines change, the lines after a blank or a missing star is written.

    A page with nothing to write is absent, so its text stays as recognition wrote it.
    """

    order = _order_zones(pages)
    written: dict[int, tuple[str, ...]] = {}
    for page in pages:
        texts = _lines_of(page, order.get(page.page_number, frozenset()))
        if texts is not None:
            written[page.page_number] = texts
    return written


def _lines_of(page: LinedPage, order: frozenset[int]) -> tuple[str, ...] | None:
    zone = order | _fill_in_zone(page)
    if not zone or not page.printed_lines:
        return None
    texts = _write(page, zone, order)
    original = tuple(line.text for line in page.lines)
    return None if texts == original else texts


def _order_zones(pages: Sequence[LinedPage]) -> dict[int, frozenset[int]]:
    """The recognised lines below an instruction that asks for the choice at the star."""

    exam_pages = [
        ExamPage(
            page.page_number,
            page.page_number - 1,
            "\n".join(line.text for line in page.lines),
        )
        for page in pages
    ]
    zones: dict[int, set[int]] = defaultdict(set)
    for line in lines_below_the_star_instruction(exam_pages):
        number = line.page.page_number
        if number is None:
            continue
        zones[number].add(line.page.text.count("\n", 0, line.offset))
    return {number: frozenset(indexes) for number, indexes in zones.items()}


def _fill_in_zone(page: LinedPage) -> frozenset[int]:
    """From the number of a question to the line before "(A)" or "A.", when B, C and D follow."""

    texts = [unicodedata.normalize("NFKC", line.text).strip() for line in page.lines]
    indexes: list[int] = []
    start: int | None = None
    for index, text in enumerate(texts):
        if _QUESTION_NUMBER.match(text):
            start = index
        if start is None or not _CHOICE_A.match(text):
            continue
        if index - start <= _QUESTION_WITHIN and _letters_follow(texts, index):
            indexes.extend(range(start, index))
        start = None
    return frozenset(indexes)


def _letters_follow(texts: Sequence[str], index: int) -> bool:
    later = " ".join(texts[index : index + _LETTERS_WITHIN + 1])
    return all(pattern.search(later) for pattern in _OTHER_LETTERS)


def _write(page: LinedPage, zone: frozenset[int], order: frozenset[int]) -> tuple[str, ...]:
    grouped: dict[int, dict[int, list[tuple[float, str]]]] = defaultdict(lambda: defaultdict(list))
    for mark in _marks(page, zone, order):
        placed = _place(mark, page, zone, order)
        if placed is None:
            continue
        index, offset = placed
        grouped[index][offset].append((mark.left, mark.text))
    return tuple(
        _with_marks(line.text, grouped.get(index, {})) for index, line in enumerate(page.lines)
    )


def _marks(page: LinedPage, zone: frozenset[int], order: frozenset[int]) -> list[_Mark]:
    blanks = [
        _Mark(line.left, line.right, line.y, _BLANK, line.box_index, line.offset)
        for line in page.printed_lines
        if line.box_index is None or line.box_index in zone
    ]
    return blanks + _missing_stars(page, order)


def _place(
    mark: _Mark, page: LinedPage, zone: frozenset[int], order: frozenset[int]
) -> tuple[int, int] | None:
    if mark.text == _STAR:
        # The star has no reported place: it stands in the gap, on that row or on the line above.
        return _place_star(mark, page, order)
    if mark.box_index is not None:
        return _at_the_offset(mark, page, zone)
    placed = _row_alone(mark.y, page, zone, skip_a_blank_already_read=True)
    if placed is not None and placed[0] in order and _is_a_choice(page.lines[placed[0]].text):
        # An order question prints its places before its choices: this is a separator.
        return None
    return placed


def _at_the_offset(mark: _Mark, page: LinedPage, zone: frozenset[int]) -> tuple[int, int] | None:
    index = mark.box_index
    if index is None or index not in zone or not 0 <= index < len(page.lines):
        return None
    if mark.offset is None:
        return None
    text = page.lines[index].text
    offset = min(max(mark.offset, 0), len(text))
    if _blank_was_read(text, offset):
        return None
    return index, offset


def _row_alone(
    y: float, page: LinedPage, zone: frozenset[int], *, skip_a_blank_already_read: bool
) -> tuple[int, int] | None:
    """A row of places with no line of text joins the lowest line above it, within three heights."""

    above = [index for index in zone if _stands_above(page.lines[index], y)]
    if not above:
        return None
    index = max(above, key=lambda item: (page.lines[item].bottom, page.lines[item].right))
    offset = len(page.lines[index].text)
    if skip_a_blank_already_read and _blank_was_read(page.lines[index].text, offset):
        return None
    return index, offset


def _is_a_choice(text: str) -> bool:
    return _NUMBERED_CHOICE.match(unicodedata.normalize("NFKC", text).lstrip()) is not None


def _stands_above(line: RecognizedLine, y: float) -> bool:
    height = line.bottom - line.top
    return height > 0 and 0 < y - line.bottom <= _HEIGHTS_ABOVE * height


def _blank_was_read(text: str, offset: int) -> bool:
    """Whether recognition already wrote a low line within two characters of this place."""

    window = text[max(0, offset - _BESIDE_THE_PLACE) : offset + _BESIDE_THE_PLACE]
    return any(character in _LOW_LINE for character in window)


def _with_marks(text: str, marks: dict[int, list[tuple[float, str]]]) -> str:
    if not marks:
        return text
    parts: list[str] = []
    rest, cut = text, 0
    for offset, group in sorted(marks.items()):
        before, rest = rest[: offset - cut], rest[offset - cut :].lstrip()
        cut = len(text) - len(rest)
        parts += [before.rstrip(), " ".join(mark for _left, mark in sorted(group))]
    return " ".join(part for part in (*parts, rest) if part)


def _missing_stars(page: LinedPage, order: frozenset[int]) -> list[_Mark]:
    if not order:
        return []
    boxes = [page.lines[index] for index in sorted(order)]
    height = statistics.median(box.bottom - box.top for box in boxes)
    if height <= 0:
        return []
    near = _lines_in_rows(_near(page.printed_lines, boxes, height), height)
    stars: list[_Mark] = []
    for three in _questions(near, height):
        if _star_was_read(page, order, three, height):
            continue
        star = _star_in_the_gap(three, boxes, height)
        if star is not None:
            stars.append(star)
    return stars


def _near(
    lines: Sequence[PrintedLine], boxes: Sequence[RecognizedLine], height: float
) -> list[PrintedLine]:
    low = min(box.top for box in boxes)
    high = max(box.bottom for box in boxes) + height
    return [line for line in lines if low <= line.y <= high]


def _lines_in_rows(lines: Sequence[PrintedLine], height: float) -> list[PrintedLine]:
    ordered = sorted(lines, key=lambda line: line.y)
    rows: list[list[PrintedLine]] = []
    for line in ordered:
        if rows and abs(line.y - rows[-1][-1].y) <= _ONE_ROW * height:
            rows[-1].append(line)
        else:
            rows.append([line])
    flat: list[PrintedLine] = []
    for row in rows:
        flat.extend(sorted(row, key=lambda line: line.left))
    return flat


def _questions(
    lines: Sequence[PrintedLine], height: float
) -> list[tuple[PrintedLine, PrintedLine, PrintedLine]]:
    """Three printed lines close enough to belong to one question. Farther apart, move on by one."""

    groups = []
    index = 0
    while index + 3 <= len(lines):
        three = lines[index : index + 3]
        if three[2].y - three[0].y > _ONE_QUESTION * height:
            index += 1
            continue
        index += 3
        groups.append((three[0], three[1], three[2]))
    return groups


def _star_was_read(
    page: LinedPage,
    order: frozenset[int],
    three: tuple[PrintedLine, PrintedLine, PrintedLine],
    height: float,
) -> bool:
    """The question already shows its star, so the gap is not a star that recognition lost."""

    above = three[0].y - _STAR_ABOVE * height
    below = three[2].y + _STAR_BELOW * height
    return any(
        above <= page.lines[index].bottom <= below and _has_a_read_star(page.lines[index].text)
        for index in order
    )


def _has_a_read_star(text: str) -> bool:
    return any(character in _READ_STARS for character in text)


def _star_in_the_gap(
    three: tuple[PrintedLine, PrintedLine, PrintedLine],
    boxes: Sequence[RecognizedLine],
    height: float,
) -> _Mark | None:
    length = statistics.median(line.right - line.left for line in three)
    gap = _gap_for_the_star(three, boxes, _Measure(height, length))
    if gap is None:
        return None
    mid = (gap.left + gap.right) / 2
    return _Mark(mid - height / 2, mid + height / 2, gap.y, _STAR)


def _gap_for_the_star(
    three: tuple[PrintedLine, PrintedLine, PrintedLine],
    boxes: Sequence[RecognizedLine],
    measure: _Measure,
) -> _Gap | None:
    """The gap at least as wide as one of the three lines. A gap between them wins over one at
    an end. When none is that wide, the place of the star is not certain."""

    between = [gap for gap in _gaps_between(three, boxes, measure) if gap.width >= measure.length]
    wide = between or [
        gap for gap in _gaps_at_the_ends(three, boxes, measure) if gap.width >= measure.length
    ]
    if not wide:
        return None
    return max(wide, key=lambda gap: (gap.width, gap.y, gap.left))


def _gaps_between(
    three: tuple[PrintedLine, PrintedLine, PrintedLine],
    boxes: Sequence[RecognizedLine],
    measure: _Measure,
) -> list[_Gap]:
    edges = _edges(boxes)
    gaps: list[_Gap] = []
    for earlier, later in pairwise(three):
        if abs(earlier.y - later.y) <= _ONE_ROW * measure.height:
            gaps.append(_Gap(later.left - earlier.right, earlier.y, earlier.right, later.left))
            continue
        gaps.append(_room_after(earlier, boxes, edges[1], measure))
        gaps.append(_room_before(later, boxes, edges[0], measure))
    return gaps


def _gaps_at_the_ends(
    three: tuple[PrintedLine, PrintedLine, PrintedLine],
    boxes: Sequence[RecognizedLine],
    measure: _Measure,
) -> list[_Gap]:
    """The room after the last line, and before the first, once text on that row has cut it.

    The room is a real edge only when text keeps it from running out to the edge of the question.
    """

    left_edge, right_edge = _edges(boxes)
    first, last = three[0], three[2]
    gaps: list[_Gap] = []
    after = _room_after(last, boxes, right_edge, measure)
    if after.right < right_edge:
        gaps.append(after)
    before = _room_before(first, boxes, left_edge, measure)
    if before.left > left_edge:
        gaps.append(before)
    return gaps


def _room_after(
    line: PrintedLine, boxes: Sequence[RecognizedLine], right_edge: float, measure: _Measure
) -> _Gap:
    left, right = _free_room(boxes, line.y, line.right, right_edge, measure)
    return _Gap(right - left, line.y, left, right)


def _room_before(
    line: PrintedLine, boxes: Sequence[RecognizedLine], left_edge: float, measure: _Measure
) -> _Gap:
    left, right = _free_room(boxes, line.y, left_edge, line.left, measure)
    return _Gap(right - left, line.y, left, right)


def _edges(boxes: Sequence[RecognizedLine]) -> tuple[float, float]:
    return min(box.left for box in boxes), max(box.right for box in boxes)


def _free_room(
    boxes: Sequence[RecognizedLine], y: float, x0: float, x1: float, measure: _Measure
) -> tuple[float, float]:
    """The open stretch from x0 to x1. Text that ends well inside it starts the stretch later,
    and text that starts well inside it ends the stretch sooner. A sliver of text does neither."""

    left, right = x0, x1
    room = measure.length / 2
    limit = _CUTS_THE_GAP * measure.height
    for box in boxes:
        if abs(box.bottom - y) > limit or box.left >= x1 or box.right <= x0:
            continue
        if box.right < x1 - room and box.right > left:
            left = box.right
        elif box.left > x0 + room and box.left < right:
            right = box.left
    return left, right


def _place_star(mark: _Mark, page: LinedPage, zone: frozenset[int]) -> tuple[int, int] | None:
    """The star fills its gap: in the line that covers the middle, else at the end of the line
    before that middle, else at the start of the line on that row. A row of its own joins the
    line above."""

    mid = (mark.left + mark.right) / 2
    row = [index for index in zone if _on_the_line(page.lines[index], mark.y)]
    inside = [index for index in row if page.lines[index].left <= mid <= page.lines[index].right]
    if inside:
        index = min(inside, key=lambda item: page.lines[item].left)
        return index, _between_the_places(page, index, mid)
    before = [index for index in row if page.lines[index].right <= mid]
    if before:
        index = max(before, key=lambda item: page.lines[item].right)
        return index, len(page.lines[index].text)
    if row:
        index = min(row, key=lambda item: page.lines[item].left)
        return index, 0
    return _row_alone(mark.y, page, zone, skip_a_blank_already_read=False)


def _between_the_places(page: LinedPage, index: int, x: float) -> int:
    """The place of x in a line, never outside the places of the printed lines beside it.

    The room of the blanks is not in the text, so the width of the characters alone can put
    x inside a word that stands behind the last blank.
    """

    line = page.lines[index]
    places = [
        (printed.left, min(max(printed.offset, 0), len(line.text)))
        for printed in page.printed_lines
        if printed.box_index == index and printed.offset is not None
    ]
    first = max((offset for left, offset in places if left < x), default=0)
    last = min((offset for left, offset in places if left >= x), default=len(line.text))
    return max(first, min(last, _character_at(line, x)))


def _on_the_line(line: RecognizedLine, y: float) -> bool:
    height = line.bottom - line.top
    return height > 0 and abs(y - line.bottom) <= _ON_THE_LINE * height


def _character_at(line: RecognizedLine, x: float) -> int:
    """The character before which x lies, by the usual width of each character."""

    total = sum(_width(character) for character in line.text) or 1
    at = line.left
    span = line.right - line.left
    for index, character in enumerate(line.text):
        step = span * _width(character) / total
        if x < at + step / 2:
            return index
        at += step
    return len(line.text)


def _width(character: str) -> int:
    return 2 if unicodedata.east_asian_width(character) in "WFA" else 1
