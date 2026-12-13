"""Keep Traditional wording intact when a model mixes Chinese scripts."""

from functools import cache
from pathlib import Path
import re

import opencc


_KANA = re.compile(r"[぀-ヿㇰ-ㇿｦ-ﾟ]")
_BOUNDARY = re.compile(r"""([，、。！？；：,.!?;:「」『』“”‘’"'《》〈〉…\r\n]+)""")


@cache
def _one_script_characters(name: str) -> frozenset[str]:
    dictionary = Path(opencc.__file__).parent / "dictionary" / name
    characters = set()
    for line in dictionary.read_text(encoding="utf-8").splitlines():
        source, _, candidates = line.partition("\t")
        if source and candidates and source not in candidates.split():
            characters.add(source)
    return frozenset(characters)


@cache
def _converter() -> opencc.OpenCC:
    return opencc.OpenCC("s2tw")


def to_traditional(text: str) -> str:
    if not text:
        return text

    simplified = _one_script_characters("STCharacters.txt")
    traditional = _one_script_characters("TSCharacters.txt")
    # Japanese quotations share characters such as 学 with Simplified Chinese.
    pieces = _BOUNDARY.split(text)
    eligible = [i for i in range(0, len(pieces), 2) if pieces[i] and not _KANA.search(pieces[i])]
    chinese = "".join(pieces[i] for i in eligible)
    whole = sum(c in simplified for c in chinese) > sum(c in traditional for c in chinese)
    if not whole and (_KANA.search(text) or not any(c in simplified or c in "据并" for c in text)):
        return text

    for i in eligible:
        pieces[i] = _convert_piece(pieces[i], whole, simplified, traditional)
    return "".join(pieces)


def _convert_piece(
    text: str, whole: bool, simplified: frozenset[str], traditional: frozenset[str]
) -> str:
    # Context distinguishes 發 from 髮. Reuse only safe positions to preserve 鄰里.
    converted = _converter().convert(text)
    if len(converted) != len(text):
        return text

    def should_convert(index: int, character: str) -> bool:
        if character == "台":
            return False
        if whole or character in simplified or character in "据并":
            return True
        neighbours = text[max(0, index - 1) : index] + text[index + 1 : index + 2]
        return any(c in simplified for c in neighbours) and not any(
            c in traditional for c in neighbours
        )

    return "".join(
        converted[i] if should_convert(i, c) else c for i, c in enumerate(text)
    )
