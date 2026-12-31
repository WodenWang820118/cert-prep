"""The blank of a sentence that a model filled with the choices.

Text recognition often loses the blank of "She had to ____ the rest of the way." A model then
writes the choices where it was: "She had to (A) walk (B) run the rest of the way." Question,
choices and answer are right, only the blank is missing.
"""

from __future__ import annotations

from collections.abc import Sequence
import re
import unicodedata

from cert_prep_backend.authoring.domain.question_text import places_of

BLANK = "____"

# Something parts the label from the choice: the "h" of "hall" is none.
_LABEL = (
    r"(?<![A-Za-z0-9])[(（\[［【]?(?P<label{}>[A-Ha-hＡ-Ｈａ-ｈ1-8１-８])"
    r"(?:[)）\]］】.．:：、]\s*|\s+|(?=[^\x00-\x7f]))"
)
_LABEL_OF_A_CHOICE = re.compile(r"^\s*" + _LABEL.format(""))
_BETWEEN_CHOICES = r"[\s,，、;；/|]*"
_ENDS_OF_A_SENTENCE = "。．.？?！!：:"
_BEHIND_A_SENTENCE = " \t\r\n\u3000」』\"'”’)）"
# The letters of "It is ____." stand on a page in many places.
_LETTERS_OF_A_SENTENCE = 8


def printed_around_the_blank(stem: str, page: str) -> str:
    """The sentence as the page prints it, when the stem has a blank and its words stand there in
    this order. Empty otherwise."""

    if "_" not in stem or len(re.findall(r"[^\W\d_]", stem)) < _LETTERS_OF_A_SENTENCE:
        return ""
    places = places_of(stem, page)
    return page[slice(*places[0])] if places else ""


def stem_with_blank(stem: str, choices: Sequence[str], page: str) -> str | None:
    """The stem with a blank in the place of its choices. None when that is not certain: the stem
    must hold all choices in their order and with their labels, once, and the page must print the
    words before and behind them as one sentence."""

    places = _places_of_the_choices(stem, choices)
    if len(places) != 1:
        return None
    start, end = places[0]
    before, after = stem[:start], stem[end:]
    # Choices behind a whole sentence were copied to its end. So were those behind which nothing
    # stands: the page alone does not tell whether a blank is lost there.
    is_at_the_end = not re.search(r"[^\W_]", after)
    if is_at_the_end and (not after.strip() or before.rstrip(_BEHIND_A_SENTENCE)[-1:] in _ENDS_OF_A_SENTENCE):
        return None
    restored = (before + BLANK + after).strip()
    return restored if printed_around_the_blank(restored, page) else None


def _places_of_the_choices(stem: str, choices: Sequence[str]) -> list[tuple[int, int]]:
    if len(choices) < 2:
        return []
    row = _BETWEEN_CHOICES.join(
        _LABEL.format(index) + _written(choice) for index, choice in enumerate(choices)
    )
    places = []
    for match in re.finditer(rf"(?:_+\s*)?{row}(?:\s*_+)?", stem):
        labels = unicodedata.normalize("NFKC", "".join(match.groups())).casefold()
        if len(set(labels)) == len(choices):
            places.append(match.span())
    return places


def _written(choice: str) -> str:
    """The choice behind a label. It can have the label itself, or open with a word like one."""

    texts = {choice.strip(), _LABEL_OF_A_CHOICE.sub("", choice, count=1).strip()} - {""}
    # The longer one first: "a horse" before "horse".
    ordered = sorted(texts, key=len, reverse=True)
    return "(?:" + "|".join(r"\s+".join(map(re.escape, text.split())) for text in ordered) + ")"
