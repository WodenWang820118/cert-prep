"""The choices that a model copied into a stem.

"Which bird sings first? (A) the wren (B) the owl" holds its choices a second time. They are cut
off when nothing of the stem follows them. A stem that only speaks of its choices ("Compare TCP/UDP",
"VLAN 30 for phones, VLAN 40 for printers", "went on to") stays as it is.
"""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import dataclass
import re
import unicodedata

from cert_prep_backend.authoring.domain.question_text import choice_texts

_LATIN = r"[0-9A-Za-zÀ-ɏ０-９Ａ-Ｚａ-ｚ]"
_LABEL = r"[0-9０-９A-DＡ-Ｄa-dａ-ｄ]"
# "(A) " stays behind when "red" is cut, and so does the "1" of "1 red".
_LABEL_IN_BRACKETS = r"\s*[(（]{label}\s*[)）]\s*$"
_LABEL_AT_THE_END = rf"\s*(?:[(（]|(?<!{_LATIN})){{label}}\s*[.．、)）]?\s*$"


@dataclass(frozen=True, slots=True)
class _Copy:
    start: int
    end: int
    has_labels: bool
    label_before: str


def without_copied_choices(stem: str, choices: Sequence[str]) -> str:
    """The stem up to the choices that were copied to its end."""

    for copy in _copies(stem, choices):
        before = re.sub(copy.label_before, "", stem[: copy.start]).strip()
        if not re.search(r"[^\W_]", stem[copy.end :]):
            # They can be there twice.
            return without_copied_choices(before, choices)
        if copy.has_labels and not before:
            return ""
    return stem.strip()


def has_choices_inside(stem: str, choices: Sequence[str]) -> bool:
    """Whether a copy of the choices stands in the stem, and more of the stem behind it."""

    return any(re.search(r"[^\W_]", stem[copy.end :]) for copy in _copies(stem, choices))


def _copies(stem: str, choices: Sequence[str]) -> Iterator[_Copy]:
    """Where choices follow each other in the stem, with labels or all of them in a row. Two words
    of a sentence can do so by chance."""

    # Each way to write a choice, and whether that has the label in it.
    written = {choice.strip(): False for choice in choices}
    if _are_labelled(choices):
        written = {choice.strip(): True for choice in choices}
        written |= {choice_texts(choice)[1].strip(): False for choice in choices}
    written = {text: has_label for text, has_label in written.items() if len(text) >= 2}
    if len(written) < 2:
        return
    # The longer one first: "a horse" before "horse".
    one = "|".join(_whole_words(text) for text in sorted(written, key=len, reverse=True))
    for row in re.finditer(rf"(?:{one})(?:\W*(?:{_LABEL}\W*)?(?:{one}))+", stem):
        copied = _last_without_a_repetition(list(re.finditer(one, row[0])))
        first, last = copied[0], copied[-1]
        # With the text of the last choice when that has its label itself.
        ahead = row[0][copied[-2].end() if len(copied) > 1 else last.end() : last.start()]
        label = re.search(_LABEL, ahead + (last[0] if written[last[0]] else ""))
        if len(copied) < (len(choices) if label is None else 2):
            continue
        label_before = _LABEL_IN_BRACKETS.format(label=_LABEL)
        if label is not None and not written[first[0]]:
            # The label left before the first choice is of the kind of the others.
            kind = r"[0-9０-９]" if label[0].isdigit() else r"[A-DＡ-Ｄa-dａ-ｄ]"
            label_before = _LABEL_AT_THE_END.format(label=kind)
        yield _Copy(row.start() + first.start(), row.end(), label is not None, label_before)


def _last_without_a_repetition(texts: list[re.Match[str]]) -> list[re.Match[str]]:
    """The last choices of a row up to one that stands there twice: the sentence before the copy
    can end with a choice."""

    found: set[str] = set()
    for index in range(len(texts) - 1, -1, -1):
        text = choice_texts(texts[index][0])[1].strip()
        if text in found:
            return texts[index + 1 :]
        found.add(text)
    return texts


def _are_labelled(choices: Sequence[str]) -> bool:
    """Whether the choices have their labels. "a lamp" and "2 hours" only open like that."""

    first = {
        re.sub(r"\W", "", unicodedata.normalize("NFKC", choice))[:1].casefold()
        for choice in choices
        if choice_texts(choice)[0] != choice_texts(choice)[1]
    }
    return first in (set("1234"[: len(choices)]), set("abcd"[: len(choices)]))


def _whole_words(text: str) -> str:
    """The pattern of the text, which is no part of a longer Latin word."""

    before = rf"(?<!{_LATIN})" if re.match(_LATIN, text) else ""
    behind = rf"(?!{_LATIN})" if re.match(_LATIN, text[-1]) else ""
    return f"{before}{re.escape(text)}{behind}"
