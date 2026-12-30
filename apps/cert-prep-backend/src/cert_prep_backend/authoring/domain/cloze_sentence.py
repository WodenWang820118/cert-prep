"""The sentence of a passage that a cloze question leaves open, with each of its choices in it.

A small language model that is told only the number of the blank does not find its place well. It
judges the finished sentences better.
"""

from __future__ import annotations

from collections.abc import Sequence
import re
import unicodedata

from cert_prep_backend.authoring.domain.question_text import choice_texts

# In brackets, one of which can be lost, or alone. A number in a date or a price, or beside Latin
# letters, belongs to the text. Before "人" or "年" it can be a blank as well as an amount.
_NUMBER = re.compile(
    r"(?:[（(【\[〔]\s*)?(?<![\dA-Za-z第])(?<!\d[-/:.,年月])(?P<number>\d+)"
    r"(?:\s*[）)】\]〕]|(?![-/:.,]?\d| ?[A-Za-z%％]))"
)
_SENTENCE_END = re.compile(r"[。！？]|[.!?](?=\s)")
_LINE_BREAK_BETWEEN_WORDS = re.compile(r"(?<=[!-~])\s*\n\s*(?=[!-~])")
# Most of a passage stands in the request already: this much on each side shows the place.
_CHARS_BESIDE_THE_BLANK = 60


def sentence_with_choices(passage: str, number: str, choices: Sequence[str]) -> list[str]:
    """The sentence once for each choice, behind the label of the choice. Nothing when the number
    of the blank does not stand in the passage exactly once."""

    places = [
        match
        for match in _NUMBER.finditer(passage)
        if unicodedata.normalize("NFKC", match["number"]) == number
    ]
    if len(places) != 1:
        return []
    before, after = passage[: places[0].start()], passage[places[0].end() :]
    # Whether a line break beside the blank keeps words apart depends on the choice.
    break_before = "\n" if re.search(r"\n\s*\Z", before) else ""
    break_after = "\n" if re.match(r"\s*\n", after) else ""
    before, after = _end_of(_one_line(before)), _start_of(_one_line(after))
    return [
        f"{label} " + _one_line(before + break_before + choice_texts(choice)[1] + break_after + after)
        for label, choice in enumerate(choices, start=1)
    ]


def _one_line(text: str) -> str:
    return _LINE_BREAK_BETWEEN_WORDS.sub(" ", text).replace("\n", "")


def _end_of(text: str) -> str:
    """From the start of the sentence. A blank that opens one often links it to the sentence
    before, which is then shown too."""

    text = text[-_CHARS_BESIDE_THE_BLANK:]
    ends = [match.end() for match in _SENTENCE_END.finditer(text) if text[match.end() :].strip()]
    return text[ends[-1] :].lstrip() if ends else text


def _start_of(text: str) -> str:
    """To the end of the sentence, or of the next one when the blank closes the sentence."""

    text = text[:_CHARS_BESIDE_THE_BLANK]
    end = next((match.end() for match in _SENTENCE_END.finditer(text) if match.start() > 0), None)
    return text[:end]
