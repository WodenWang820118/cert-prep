"""Which questions of a paper without a numbered instruction ("問題10 …") stand below a text.

There the reader of the passages (`exam_passages`) has nothing that tells where a passage starts, or
that there is one. The text itself is not given: this only tells that a question is about one, so
that the learner looks into the source. The choices can have numbers or letters, and a question
counts whether or not the question reader could read it.

A question is about a text when a block of sentences stands above it, or an instruction that asks
to read one; the questions behind it are, too, up to another instruction, another part of the paper
or numbers that start again. What can also be directions, a title, a form to fill in or the end of
the question before is no such block: words and single sentences must not send the learner to a text.
"""

from __future__ import annotations

from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
import re

from .exam_instructions import exam_groups
from .exam_labels import CHOICE_LABELS, inline_labels, leading_number, matching_text
from .exam_pages import ExamLine, ExamPage, page_runs, printed_lines, printed_width

# Directions in other words than those below are seldom so long: 70 characters of Chinese or
# Japanese, 140 letters.
_WIDTH_OF_A_TEXT = 140
# With more questions below it a text is the introduction of the paper.
_QUESTIONS_ABOUT_A_TEXT_AT_MOST = 15
# A choice has at most this many lines.
_LINES_OF_A_CHOICE = 3
# A number this far below that of a question can be one whose choices were not found.
_QUESTIONS_NOT_READ_AT_MOST = 4
# A line this close to the longest one beside it is full, so its sentence can go on.
_FULL_LINE = 0.75

_LETTERS = "ABCDE"
# Not the circled numbers: "57①" is question 57.
_HALF_WIDTH = {code: code - 0xFEE0 for code in range(0xFF01, 0xFF5F)}
# "(A)", "A." or "(1)", at the start of a line or behind other choices.
_CHOICE_LABEL = re.compile(
    r"(?:(?<!\S)|(?=[(\[【]))(?:[(\[【]?\s*(?P<letter>[A-Ea-e])\s*[)\]】.:、]|\((?P<digit>[1-4])\))"
    r"\s*(?=\S)"
)
_MARKED = re.compile(r"\s*\d{1,3}\s*[.．)）]")
_PART_OF_THE_PAPER = re.compile(
    r"\s*(?:[一二三四五六七八九十]{1,3}\s*[、.．]|[壹貳參肆伍陸柒捌玖拾]\s*[、.．]"
    r"|第\s*[一二三四五六七八九十\d]{1,3}\s*(?:部分|大題|大题|部(?=\s*$|[:：、.．(（\s]))"
    r"|(?i:part|section|unit)\s+(?:\d{1,2}|[IVX]{1,4}|[A-H])"
    r"(?=\s*(?:$|[:：.．(（–—\-ぁ-ヿ一-鿿])|\s+[A-Z])"
    r"|[IVX]{1,4}\s*[.．]\s|[Ⅰ-Ⅹ])"
)
_SENTENCE = re.compile(r"[^。！？!?.]*(?:[。！？!?]|[.](?=\s|$)|[.]|$)[」』”\")）]*", re.DOTALL)
_ENDS = re.compile(r"[。！？!?.][」』”\")）]*\s*$")
# Not the context ("上下文"), a dialogue or a lesson: words and grammar are asked with those, too.
_THE_TEXT = (
    r"\s+(?:(?:the|this|these|each|an?|following|next|short|below|two|three)\s+)+"
    r"(?:passages?|texts?|articles?|stor(?:y|ies)|e-?mails?|notices?|advertisements?|paragraphs?"
    r"|(?<=following )letters?)\b(?!\s+of\b)"
)
_ASKS_TO_READ_A_TEXT = re.compile(
    r"(?:閱讀|阅读|閲讀|讀|读|根據|根据|依據|依据)[^，,、。]{0,8}?"
    r"(?:短文|文章|本文|(?<!上)下文(?![意的與与和])|選文|选文|篇章)"
    r"|(?:文章|本文)を.{0,4}読[んみ]"
    rf"|(?:^|[.:：]\s*)[Rr]ead{_THE_TEXT}|\b(?:refers? to|[Bb]ased on|[Aa]ccording to){_THE_TEXT}"
)
# Said to the person who sits the exam. From such a word on a paragraph counts for no text.
_DIRECTIONS = re.compile(
    r"なさい|選んで|えらんで|空欄|下線|語彙|番号を書|(?:答え|書い|入れ|塗っ|つけ|マークし)てください"
    r"|解答|受験|問題用紙|この問題では|試験"
    r"|選出|选出|選擇|选择|選填|选填|勾選|勾选|圈選|圈选|作答|答案|答題|答题|試題|试题|題目|题目"
    r"|各題|各题|每題|每题|小題|小题|本題|本题|考生|試卷|试卷|考試|考试|測驗|测验|配分|計分|得分"
    r"|句子|字詞|字词|詞語|词语|成語|成语|空格|選項|选项|代號|代号|詞彙|词汇|字彙|語法|语法|文法"
    r"|\b(?i:choose|select|circle|tick|questions?|answers?|candidates?|exam|test|marks?|worksheet"
    r"|blanks?|gaps?|sentences?|phrases?|items?|underlined|vocabulary|grammar|closest in meaning)\b"
    r"|^\s*(?:[請请]|下列|You have|Do not|(?:Pick|Fill|Complete|Match|Write|Rewrite|Put|Underline|Cross"
    r"|Correct|Rearrange|Look|Listen|Read|Use|Work|Check)\b)",
    re.MULTILINE,
)


@dataclass(frozen=True, slots=True)
class QuestionWithoutInstruction:
    """A question with no numbered instruction above it, with its text up to the next question."""

    page_number: int | None
    number: int
    text: str
    # What stands above its first choice; empty where that has another label than the first one.
    stem: str
    is_about_a_text: bool


@dataclass(frozen=True, slots=True)
class _Label:
    line: int
    value: int
    is_letter: bool = False
    # "9." or "9)", as papers number their questions.
    is_marked: bool = False


@dataclass(frozen=True, slots=True)
class _Start:
    """The line that opens a question, its number, and the labels of its choices."""

    line: int
    number: int
    choices: list[_Label]


@dataclass(frozen=True, slots=True)
class _Above:
    """What stands between a question and the last choice of the one before."""

    has_text: bool = False
    # An instruction or another part of the paper.
    ends_a_text: bool = False


def questions_without_instruction(
    pages: Sequence[ExamPage],
) -> tuple[QuestionWithoutInstruction, ...]:
    lines_by_page = printed_lines(pages)
    questions: list[QuestionWithoutInstruction] = []
    for run in page_runs(pages):
        lines = [line for page in run for line in lines_by_page[page]]
        for group in exam_groups(lines):
            if group.heading is None:
                questions += _questions(group.body)
    return tuple(questions)


def _questions(lines: Sequence[ExamLine]) -> list[QuestionWithoutInstruction]:
    starts = list(_starts(lines))
    found: list[QuestionWithoutInstruction] = []
    below_one_text: list[int] = []
    has_text = False
    before: _Start | None = None
    widest: dict[ExamPage, int] = {}
    for line in lines:
        widest[line.page] = max(widest.get(line.page, 0), printed_width(line.text))
    for start, following in zip(starts, [*starts[1:], None], strict=False):
        above = _above(lines, before, start, widest)
        starts_again = before is not None and start.number <= before.number
        if above.has_text or above.ends_a_text or starts_again:
            has_text = above.has_text
            below_one_text = []
        if has_text:
            below_one_text.append(len(found))
        end = _end_of_the_question(
            lines, start, len(lines) if following is None else following.line
        )
        found.append(
            QuestionWithoutInstruction(
                page_number=lines[start.line].page.page_number,
                number=start.number,
                text=_text(lines[start.line : end]),
                stem=_text(lines[start.line : start.choices[0].line])
                if start.choices[0].value == CHOICE_LABELS[0]
                else "",
                is_about_a_text=has_text,
            )
        )
        if len(below_one_text) > _QUESTIONS_ABOUT_A_TEXT_AT_MOST:
            for index in below_one_text:
                found[index] = replace(found[index], is_about_a_text=False)
            has_text, below_one_text = False, []
        before = start
    return found


def _end_of_the_question(lines: Sequence[ExamLine], start: _Start, end: int) -> int:
    """What stands below another part or instruction belongs to a question that was not found."""

    behind = range(start.choices[-1].line + 1, end)
    return next((i for i in behind if _opens_a_part(lines[i]) or _directs(lines[i].text)), end)


def _text(lines: Sequence[ExamLine]) -> str:
    return "\n".join(line.text for line in lines)


def _above(
    lines: Sequence[ExamLine],
    before: _Start | None,
    start: _Start,
    widest: Mapping[ExamPage, int],
) -> _Above:
    begin = 0 if before is None else before.choices[-1].line
    if before is None and start.number == 1:
        # What fills the pages before the first question can be the introduction of the paper.
        page = lines[start.line].page
        begin = next(index for index, line in enumerate(lines) if line.page is page)
    choices = [] if before is None else before.choices
    # The question before can have lost its number.
    behind = begin if before is None else begin + 1
    for row in _rows(lines[behind : start.line]):
        choices = [replace(label, line=behind + label.line) for label in row]
    block = lines[choices[-1].line if choices else begin : start.line]
    # The first line below choices is the last of them.
    unread = _question_not_read(block, before, start, first_line=1 if choices else 0)
    above = block if unread is None else block[:unread]
    if choices:
        lost = max(CHOICE_LABELS[-1] - max(label.value for label in choices), 0)
        above = _behind_the_choices(above, lost, widest)
    if unread is None:
        return _read(above)
    first, second = _read(above), _read(_behind_the_question(block[unread:]))
    return _Above(
        has_text=second.has_text or (first.has_text and not second.ends_a_text),
        ends_a_text=first.ends_a_text or second.ends_a_text,
    )


def _read(block: Sequence[ExamLine]) -> _Above:
    parts = [index for index, line in enumerate(block) if _opens_a_part(line)]
    paragraphs = list(_paragraphs(block[parts[-1] if parts else 0 :]))
    directions = [found for found in map(_DIRECTIONS.search, paragraphs) if found]
    asks_to_read = any(map(_ASKS_TO_READ_A_TEXT.search, paragraphs))
    text = "".join("".join(map(_sentences_of_a_text, paragraphs)).split())
    return _Above(
        has_text=asks_to_read or printed_width(text) >= _WIDTH_OF_A_TEXT,
        ends_a_text=bool(parts or directions),
    )


def _paragraphs(block: Sequence[ExamLine]) -> Iterator[str]:
    """The text without titles. A line of a text is full,
    or it ends a sentence; one that is not full ends its paragraph, too."""

    widest = max((printed_width(line.text) for line in block), default=0)
    lines: list[str] = []
    for line in block:
        is_full = printed_width(line.text) >= _FULL_LINE * widest
        if is_full or _ENDS.search(line.text) or _directs(line.text):
            lines.append(line.text.strip())
        if not is_full:
            yield "\n".join(lines)
            lines = []
    yield "\n".join(lines)


def _sentences_of_a_text(paragraph: str) -> str:
    """The whole sentences before the first that is a direction: it can go on in the next ones."""

    sentences: list[str] = []
    for match in _SENTENCE.finditer(paragraph):
        if _DIRECTIONS.search(match[0]) or _ASKS_TO_READ_A_TEXT.search(match[0]):
            break
        if _ENDS.search(match[0]):
            sentences.append(match[0])
    return "".join(sentences)


def _question_not_read(
    block: Sequence[ExamLine], before: _Start | None, start: _Start, *, first_line: int
) -> int | None:
    """The line of the first question above this one whose choices have no labels."""

    numbers = range(start.number - _QUESTIONS_NOT_READ_AT_MOST, start.number)
    if before is not None:
        starts_again = start.number <= before.number
        end = before.number + 1 + _QUESTIONS_NOT_READ_AT_MOST if starts_again else start.number
        numbers = range(before.number + 1, end)
    for label in _labels(block):
        is_number = label.is_marked or (before is not None and not label.is_letter)
        if label.line >= first_line and is_number and label.value in numbers:
            return label.line
    return None


def _behind_the_question(block: Sequence[ExamLine]) -> Sequence[ExamLine]:
    """The lines from the first that can be none of its choices."""

    for index in range(1, len(block)):
        if _opens_a_part(block[index]) or _directs(block[index].text):
            return block[index:]
    return []


def _behind_the_choices(
    block: Sequence[ExamLine], lost: int, widest: Mapping[ExamPage, int]
) -> Sequence[ExamLine]:
    """The lines that belong neither to the choice in the first line nor to those whose labels were
    lost. Each can go on over some lines, also over the page."""

    below = [index for index in range(1, len(block)) if block[index].text.strip()]
    lines = _LINES_OF_A_CHOICE * (1 + lost)
    if not lost and _is_whole(block[0], [block[index] for index in below[:lines]], widest):
        lines = 0
    for count, index in enumerate(below):
        if count >= lines or _opens_a_part(block[index]) or _directs(block[index].text):
            return block[index:]
    return []


def _is_whole(choice: ExamLine, below: Sequence[ExamLine], widest: Mapping[ExamPage, int]) -> bool:
    """Whether a last choice ends with its line: a few words, beside which the line had room. One
    that is a sentence can have a second one."""

    width_below = max((printed_width(line.text) for line in below), default=0)
    had_room = printed_width(choice.text) < _FULL_LINE * min(widest[choice.page], width_below)
    return had_room and _ENDS.search(choice.text) is None


def _opens_a_part(line: ExamLine) -> bool:
    return _PART_OF_THE_PAPER.match(line.text) is not None


def _directs(text: str) -> bool:
    return _DIRECTIONS.search(text) is not None or _ASKS_TO_READ_A_TEXT.search(text) is not None


def _starts(lines: Sequence[ExamLine]) -> Iterator[_Start]:
    """The questions: a number whose next label is the first one of its choices."""

    labels = _labels(lines)
    index = 0
    behind = 0
    before: int | None = None
    while index < len(labels) - 1:
        # Below "(2)", the number of a text, the 1 with choices of its own is question 1.
        if not _opens(labels, index) or _opens(labels, index + 1):
            index += 1
            continue
        end = index + 2
        while end < len(labels) and _follows(labels[index + 1 : end], labels[end]):
            end += 1
        following = labels[end].value if end < len(labels) else None
        label = _own_number(labels[behind : index + 1], before, following)
        yield _Start(label.line, label.value, labels[index + 1 : end])
        behind = index = end
        before = label.value


def _opens(labels: Sequence[_Label], index: int) -> bool:
    if index + 1 >= len(labels) or labels[index].is_letter:
        return False
    first = labels[index + 1]
    return first.is_letter or first.value == CHOICE_LABELS[0]


def _own_number(labels: Sequence[_Label], before: int | None, following: int | None) -> _Label:
    """The number of a question among those above its choices: a line of its stem can start with
    one, too. It goes on to the question behind, or from the one before, or is printed as one."""

    *others, nearest = [label for label in labels if not label.is_letter]
    marked = [] if nearest.is_marked else [label for label in others if label.is_marked]
    expected = [nearest.value] if before is None else [nearest.value, before + 1]
    for label in marked:
        if label.value in expected:
            return label
    goes_on = before is not None and 0 < nearest.value - before <= _QUESTIONS_NOT_READ_AT_MOST
    return nearest if goes_on or nearest.value + 1 == following or not marked else marked[0]


def _follows(choices: Sequence[_Label], label: _Label) -> bool:
    """Whether this is a further choice. Recognition can put the letters in another order."""

    if label.is_letter:
        return choices[-1].is_letter and label.value not in [choice.value for choice in choices]
    return label.value in CHOICE_LABELS and (
        not choices[-1].is_letter and label.value == choices[-1].value + 1
    )


def _rows(lines: Sequence[ExamLine]) -> Iterator[list[_Label]]:
    """The labels that follow each other as those of choices do. Two letters alone are the
    speakers of a dialogue."""

    row: list[_Label] = []
    for label in [*_labels(lines), None]:
        if label is not None and row and _follows(row, label):
            row.append(label)
            continue
        if len(row) > (2 if row and row[0].is_letter else 1):
            yield row
        row = [] if label is None else [label]


def _labels(lines: Sequence[ExamLine]) -> list[_Label]:
    labels: list[_Label] = []
    for index, line in enumerate(lines):
        text = matching_text(line.text.translate(_HALF_WIDTH)).strip()
        letter = _CHOICE_LABEL.match(text)
        number = leading_number(text)
        if letter is not None and letter["letter"]:
            labels += _choices_in_line(index, text, 0)
        elif number is not None and not number.can_be_text:
            labels.append(_Label(index, number.value, is_marked=_MARKED.match(text) is not None))
            others = _choices_in_line(index, text, number.end, number.value)
            if len(others) > 1 or (others and others[0].value == number.value + 1):
                labels += others
    return labels


def _choices_in_line(index: int, text: str, start: int, before: int = 0) -> list[_Label]:
    """The labels that follow each other in a line, from the first or the one after `before`."""

    found = [(label.start, label.value, False) for label in inline_labels(text, start)]
    for match in _CHOICE_LABEL.finditer(text, start):
        letter = match["letter"]
        value = _LETTERS.index(letter.upper()) + 1 if letter else int(match["digit"])
        found.append((match.start(), value, letter is not None))
    labels: list[_Label] = []
    for _, value, is_letter in sorted(found):
        if labels:
            goes_on = value == labels[-1].value + 1 and is_letter == labels[-1].is_letter
        else:
            goes_on = is_letter or value in (1, before + 1)
        if goes_on:
            labels.append(_Label(index, value, is_letter))
    return labels
