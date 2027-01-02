"""The choices of a question with the letters A to D, which the question reader does not read.

Behind the number of such a question its choices would stand in the stem, or in one choice of
another question. A letter is a label only where labels stand: "Class A" and "A: 10, B: 20" are
text.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise
import re
import unicodedata

_LETTERS = ("ABCD", "abcd")
# "A.", "a)", "[A]", "A:", or a letter alone before other text than the next letter.
_LETTER = re.compile(
    r"(?<!\S)(?P<open>[（(\[［【])?(?P<letter>[A-Da-dＡ-Ｄａ-ｄ])"
    r"(?:(?P<mark>[）)\]］】.．:：])(?=\s*\S)|(?=\s(?![A-Da-dＡ-Ｄａ-ｄ](?:\s|$))\S))"
)
_ENDS_OF_A_SENTENCE = "。．.？?！!：:"
_COMMAS = (",", "，", "、")


@dataclass(frozen=True, slots=True)
class _Letter:
    name: str
    start: int
    end: int
    is_marked: bool
    # "(A)": it can also refer to a text.
    is_enclosed: bool
    opens_a_line: bool
    # At the start of a line, or behind a sentence.
    can_open_a_list: bool


def has_lettered_choices(lines: Sequence[str], *, in_a_choice: bool) -> bool:
    """Whether these lines of a stem, or of a choice, hold lettered choices: all four, or fewer
    where labels stand for certain. A choice that opens with a letter can be a dialogue, or hold
    values; a stem can be the first line of a dialogue between two."""

    text = "\n".join(" ".join(line.split()) for line in lines)
    letters = [_letter(text, match) for match in _LETTER.finditer(text)]
    return any(
        _are_labels(text, [letter for letter in letters if letter.name in names], names, in_a_choice)
        for names in _LETTERS
    )


def _letter(text: str, match: re.Match[str]) -> _Letter:
    start = match.start()
    opens_a_line = start == 0 or text[start - 1] == "\n"
    return _Letter(
        name=unicodedata.normalize("NFKC", match["letter"]),
        start=start,
        end=match.end(),
        is_marked=match["mark"] is not None,
        is_enclosed=match["open"] is not None,
        opens_a_line=opens_a_line,
        can_open_a_list=opens_a_line or text[start - 2] in _ENDS_OF_A_SENTENCE,
    )


def _are_labels(text: str, letters: Sequence[_Letter], names: str, in_a_choice: bool) -> bool:
    plain = [letter for letter in letters if letter.is_marked and not letter.is_enclosed]
    opens_with_one = any(letter.start == 0 for letter in plain)
    # Labels at the start of lines. In a choice the text of another question stands above them.
    if len(_in_order(names, [x for x in letters if x.opens_a_line])) == len(names):
        return True
    # An opening A can be the article in a sentence that names B, C and D and
    # is followed by the question. Keep marked labels and lists behind the question.
    if not in_a_choice and text.startswith("A ") and text.endswith(("?", "？")):
        row = _in_order(names, letters)
        if (
            len(row) == len(names)
            and not any(x.is_marked for x in row[:-1])
            and re.search(r"\.\s", text[row[-1].start :])
        ):
            letters = [x for x in letters if x.start]
    if in_a_choice and not opens_with_one:
        if len(_in_order(names, [x for x in plain if x.opens_a_line])) >= 2:
            return True
    # Labels within a line, where no comma ends a choice. Letters without a mark can be words of
    # a sentence, unless the first stands where a list can start.
    within_lines = (
        (plain, 3 if in_a_choice != opens_with_one else len(names)),
        ([x for x in letters if x.is_marked], len(names)),
        (
            [
                x
                for x in letters
                if x.name != names[0] or x.can_open_a_list and (x.start or not in_a_choice)
            ],
            len(names),
        ),
    )
    return any(
        len(row := _in_order(names, found)) >= enough and not _has_commas(text, row)
        for found, enough in within_lines
    )


def _in_order(names: str, letters: Sequence[_Letter]) -> list[_Letter]:
    """The letters that follow each other from the first one."""

    row: list[_Letter] = []
    for letter in letters:
        if len(row) < len(names) and letter.name == names[len(row)]:
            row.append(letter)
    return row


def _has_commas(text: str, row: Sequence[_Letter]) -> bool:
    return any(
        text[letter.end : following.start].rstrip().endswith(_COMMAS)
        for letter, following in pairwise(row)
    )
