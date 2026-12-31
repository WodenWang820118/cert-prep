"""What the end of a printed line says about the next one."""

from __future__ import annotations

import re

_SENTENCE_END = re.compile(r"[。．.？?！!」』）)]\s*$")
_FULL_STOP = re.compile(r"[。？?！!]\s*$")
_IS_OPEN = re.compile(r"[（(「『、,]\s*$")
# "It is described in" goes on with the name of a section, "開館して" with another word.
_GOES_ON_WITH_A_NAME = re.compile(r"\b(?i:in|of|on|to|from|see|and|or|the|by|for|with|at|under)\s*$")
_GOES_ON_WITH_A_WORD = re.compile(r"[てでのをにがはともへや是]\s*$")


def ends_a_sentence(text: str) -> bool:
    return _SENTENCE_END.search(text) is not None


def ends_with_a_full_stop(text: str) -> bool:
    return _FULL_STOP.search(text) is not None


def is_open(text: str) -> bool:
    """Whether the line ends inside a bracket or a list: the next one belongs to it."""

    return _IS_OPEN.search(text) is not None


def goes_on_with_a_name(text: str) -> bool:
    return _GOES_ON_WITH_A_NAME.search(text) is not None


def can_go_on(text: str) -> bool:
    """Whether the last word asks for another one. A choice can end so, too."""

    return goes_on_with_a_name(text) or _GOES_ON_WITH_A_WORD.search(text) is not None
