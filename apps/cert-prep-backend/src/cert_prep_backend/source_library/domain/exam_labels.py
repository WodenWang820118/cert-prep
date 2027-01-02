"""The numbers a printed exam puts before its questions and choices, as text recognition gives them.

A question is printed as "45", "45.", "45）" or "（45）", a choice as "1", "1." or "1)", in half or
full width, and the space behind either can be lost. Recognition takes a "1" for "I", "Ⅰ", "l" or
"|". A digit that counts something ("3人です", "82年で") is text.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
import re

CHOICE_LABELS = (1, 2, 3, 4)

_ASCII_DIGITS = str.maketrans("０１２３４５６７８９", "0123456789")
_JAPANESE = "぀-ヿ㐀-鿿"
_READ_AS_ONE = re.compile(
    rf"(?P<before>^\s*[（(]?|(?<=[。?？])\s*|(?<=問題)\s*)[ⅠIl|](?=\s*(?:$|[\d.．、，）（(){_JAPANESE}]))"
)
_ONE_IN_A_LIST = re.compile(r"[ⅠIl|](?=\s?234)")

_COUNTER = "人個箱倍番章年月日目歳回時分円点本件冊枚台階泊度割"
# "3人です" counts; "1日本", "2本田さん" are a label and a word.
_COUNTS = (
    rf"[{_COUNTER}](?![一-鿿])|つ(?=[のはがにでをもとめ、。\s]|$)|番目|年間|時間|ヶ月|か月|カ月"
)
# What makes a number a part of a decimal, a date, a time, a range or a list.
_JOINED = r"[.．,，]\d|\s*[:：~〜～/／・･%％]|、\s*\d|[-−]\d"
_NUMBER_AT_START = re.compile(
    rf"\s*+(?:(?P<open>[（(])\s*+)?(?P<number>\d{{1,3}})(?!\d|{_JOINED})"
    r"(?P<close>\s*+(?:[.．]\s*+)?[）)])?(?P<dot>[.．、])?\s*+"
)
# "1 of the four?" counts too, if the question ends before the next number.
_COUNTS_AT = re.compile(rf"{_COUNTS}|\s+of(?=\s[^\d?？]*[?？])")
_LABEL_IN_LINE = re.compile(
    rf"(?<![\d.．,，A-Za-zＡ-Ｚ注第題（(・･、-])(?P<label>[1-4])(?!\d|{_JOINED})"
    r"(?:[.．])?\s*+(?=\S)"
)


@dataclass(frozen=True, slots=True)
class LeadingNumber:
    """The number a line starts with, and where the text behind it starts."""

    value: int
    end: int
    # It can also count what follows it, as in "3人です".
    can_be_text: bool = False
    # Printed with a parenthesis, "45）" or "（45）".
    in_parenthesis: bool = False
    # "（45）": the passages of a group are numbered in this way, too.
    is_enclosed: bool = False


@dataclass(frozen=True, slots=True)
class InlineLabel:
    """A choice label behind other text of its line."""

    value: int
    start: int
    end: int
    # White space before it sets it off from the text.
    set_off: bool
    can_be_text: bool


def matching_text(text: str) -> str:
    """The line as patterns read it: every character stays at its place."""

    text = text.translate(_ASCII_DIGITS)
    text = _READ_AS_ONE.sub(lambda match: f"{match['before']}1", text)
    return _ONE_IN_A_LIST.sub("1", text)


def leading_number(text: str) -> LeadingNumber | None:
    """The number at the start of a line given by `matching_text`."""

    match = _NUMBER_AT_START.match(text)
    if match is None or (match["open"] and not match["close"]):
        return None
    marked = bool(match["close"] or match["dot"])
    return LeadingNumber(
        value=int(match["number"]),
        end=match.end(),
        can_be_text=not marked and _COUNTS_AT.match(text, match.end("number")) is not None,
        in_parenthesis=bool(match["close"]),
        is_enclosed=bool(match["open"]),
    )


def number_before_a_quantity(text: str) -> LeadingNumber | None:
    """Of "82年で建て直された" the 8: the number of a question whose text starts with "2年で"."""

    number = leading_number(text)
    if number is None or not number.can_be_text or number.value < 10:
        return None
    return LeadingNumber(value=number.value // 10, end=number.end - 1, can_be_text=True)


def inline_labels(text: str, start: int) -> Iterator[InlineLabel]:
    """The digits behind `start` that can be the labels of further choices on the line."""

    for match in _LABEL_IN_LINE.finditer(text, start):
        before = text[match.start() - 1] if match.start() else " "
        yield InlineLabel(
            value=int(match["label"]),
            start=match.start(),
            end=match.end(),
            set_off=before.isspace(),
            can_be_text=_COUNTS_AT.match(text, match.end("label")) is not None,
        )
