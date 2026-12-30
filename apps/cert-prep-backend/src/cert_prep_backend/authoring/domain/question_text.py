"""The texts of a question as they are compared: a model and the source write them differently."""

from __future__ import annotations

from collections.abc import Sequence
from os.path import commonprefix
import re
import unicodedata

_CHOICE_LABEL = re.compile(r"^\s*\(?[1-4A-Da-d](?:[).:]\s*|\s+|(?=[^\W\dA-Za-z]))")

# A word of three letters with another one is another word.
_LETTERS_WITH_ONE_MISREAD = 4


def characters(text: str) -> str:
    """The text without white space, punctuation and differences in width; signs alone stay."""

    compact = "".join(unicodedata.normalize("NFKC", text).split())
    return re.sub(r"\W", "", compact) or compact


def places_of(text: str, page: str) -> list[tuple[int, int]]:
    """Where the page has the letters and digits of the text, whatever stands between them."""

    # "_" is a blank, which recognition can lose.
    def compared(part: str) -> str:
        return re.sub(r"[\W_]", "", unicodedata.normalize("NFKC", part)).casefold()

    printed = [(char, index) for index, sign in enumerate(page) for char in compared(sign)]
    wanted, on_page = compared(text), "".join(char for char, _ in printed)
    starts = re.finditer(f"(?={re.escape(wanted)})", on_page) if wanted else ()
    return [
        (printed[start][1], printed[start + len(wanted) - 1][1] + 1)
        for start in (found.start() for found in starts)
    ]


def choice_texts(choice: str) -> tuple[str, str]:
    """The choice as it is written, and without the label that can stand before it."""

    choice = unicodedata.normalize("NFKC", choice)
    return choice, _CHOICE_LABEL.sub("", choice, count=1)


def is_written_in(text: str, source: str) -> bool:
    """Whether the source has these characters, in capital or small letters. In four or more of
    them one may be another, missing or too many: text recognition misreads, and a model corrects.
    Not so with a number in them: another one is another answer."""

    text, source = characters(text).casefold(), characters(source).casefold()
    if not text or text in source:
        return bool(text)
    # With one difference one half is whole, and the other one follows it, or stands before it.
    can_be_misread = len(text) >= _LETTERS_WITH_ONE_MISREAD and not re.search(r"\d", text)
    return can_be_misread and (
        _has_with_one_difference(text, source) or _has_with_one_difference(text[::-1], source[::-1])
    )


def _has_with_one_difference(text: str, source: str) -> bool:
    half, rest = text[: len(text) // 2], text[len(text) // 2 :]
    start = source.find(half)
    while start >= 0:
        following = source[start + len(half) : start + len(text) + 1]
        same = len(commonprefix([rest, following]))
        if (
            following[same + 1 :].startswith(rest[same + 1 :])
            or following[same:].startswith(rest[same + 1 :])
            or following[same + 1 :].startswith(rest[same:])
        ):
            return True
        start = source.find(half, start + 1)
    return False


def number_in(text: str | None) -> int | None:
    """The question number in a text that holds one number only."""

    numbers = re.findall(r"\d{1,3}", text or "")
    return int(numbers[0]) if len(numbers) == 1 else None


_LONGEST_COMPLETION = 200
_LINE_END_HYPHEN = r"[-\u00ad\u2010\u2011][ \t]*\n"
_LABEL_AND_SPACES = 20
# Where the choices end for certain: a blank line, or the number of the next question.
_AFTER_THE_CHOICES = r"\n[ \t]*\n|\n[ \t]*\d{1,3}[.):]\s"


def choices_as_printed(choices: Sequence[str], page: str) -> tuple[str, ...] | None:
    """The choices, with those that end inside a word completed from the page. None when one of
    them cannot be completed with certainty: a damaged choice is worse than no question."""

    page = unicodedata.normalize("NFKC", page).replace("\r\n", "\n")
    is_last = len(choices) - 1
    completed: list[str] = []
    for index, choice in enumerate(choices):
        whole = _choice_as_printed(choice, page, index=index, is_last=index == is_last)
        if whole is None:
            return None
        completed.append(whole)
    texts = {" ".join(choice_texts(choice)[1].casefold().split()) for choice in completed}
    return None if completed != list(choices) and len(texts) < len(completed) else tuple(completed)


def _choice_as_printed(choice: str, page: str, *, index: int, is_last: bool) -> str | None:
    """Only a choice that stands behind its own label on the page is printed there as one."""

    written, text = choice_texts(choice)
    # What looks like a label can be the word "A".
    for label, words in (("", written), (written[: len(written) - len(text)], text)):
        places = _places(words, page)
        labels = [found for start, _ in places if (found := _label(page, start, index))]
        if not labels:
            continue
        if not all(_goes_on(page, end) for _, end in places):
            return choice
        if len(places) > 1:
            return None
        whole = _whole_choice(page, places[0], labels[0], is_last=is_last)
        return None if whole is None else label + whole
    return choice


def _places(text: str, page: str) -> list[tuple[int, int]]:
    words = text.split()
    if not words or not _parts_words_by_spaces(words[-1][-1]):
        return []
    pattern = r"\s+".join(re.escape(word) for word in words)
    found = re.finditer(rf"(?<!\w)(?=({pattern}))", page, re.IGNORECASE)
    return [found_text.span(1) for found_text in found]


def _label(page: str, start: int, index: int) -> tuple[str, str, str] | None:
    """The label of this choice directly before the place: "(", "c", ")"."""

    if index >= 4:
        return None
    signs = "1234"[index] + "ABCD"[index] + "abcd"[index]
    before = page[max(0, start - _LABEL_AND_SPACES) : start]
    if start <= _LABEL_AND_SPACES:
        before = "\n" + before
    label = re.search(rf"\s(\(?)([{signs}])([).:])\s*\Z", before)
    return None if label is None else (label[1], label[2], label[3])


def _goes_on(page: str, end: int) -> bool:
    """Whether the word does. Behind a hyphen at the end of a line, a capital letter or a label
    is no part of it."""

    over_the_line = re.compile(rf"{_LINE_END_HYPHEN}(?![a-d][).:])(.)").match(page, end)
    if over_the_line is not None:
        return over_the_line[1].islower()
    return end < len(page) and _parts_words_by_spaces(page[end])


def _whole_choice(
    page: str, place: tuple[int, int], label: tuple[str, str, str], *, is_last: bool
) -> str | None:
    start, cut = place
    after = re.compile(_AFTER_THE_CHOICES).search(page, cut)
    end = len(page) if after is None else after.start()
    if not is_last:
        opening, sign, closing = label
        next_label = re.escape(opening + chr(ord(sign) + 1) + closing)
        labels = [*re.finditer(rf"\s{next_label}(?=\s|[^\W\d])", page[cut:end])]
        # The initial of a name in the choice looks like a label, too.
        if len(labels) != 1:
            return None
        end = cut + labels[0].start()
    whole = page[start:end].strip()
    # What stands on a further line below the last choice can be something else.
    is_uncertain = is_last and "\n" in whole
    if is_uncertain or re.search(_LINE_END_HYPHEN, whole) or len(whole) > _LONGEST_COMPLETION:
        return None
    return " ".join(whole.split())


def _parts_words_by_spaces(character: str) -> bool:
    """A letter, but not of Japanese, Chinese or Korean."""

    scripts = ("CJK", "HIRAGANA", "KATAKANA", "HANGUL")
    return character.isalpha() and not unicodedata.name(character, "").startswith(scripts)
