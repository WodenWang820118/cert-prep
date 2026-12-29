"""The texts of a question as they are compared: a model and the source write them differently."""

from __future__ import annotations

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
