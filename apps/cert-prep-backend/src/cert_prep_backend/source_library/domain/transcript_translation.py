"""Whether the words of a recording need a translation, and whether an answer is one."""

from __future__ import annotations

import re

_KANA = re.compile("[\u3041-\u30ff]")
_IDEOGRAPH = re.compile("[\u4e00-\u9fff]")


def is_chinese(transcript: str) -> bool:
    """Of a whole recording: Chinese may quote some Japanese, and a short Japanese sentence
    can be without kana."""

    return bool(_IDEOGRAPH.search(transcript)) and not is_japanese(transcript)


def is_japanese(text: str) -> bool:
    """Kana among the ideographs of Chinese are a name or a quotation."""

    ideographs, kana = len(_IDEOGRAPH.findall(text)), len(_KANA.findall(text))
    return kana > 0 and kana * 2 >= ideographs


def is_translation(answer: str, *, of: str) -> bool:
    """A model often gives the Japanese back, as it was or with small changes."""

    answer = answer.strip()
    return bool(answer) and answer != of.strip() and not is_japanese(answer)
