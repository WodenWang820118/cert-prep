"""Shared question contracts."""

from __future__ import annotations

from enum import StrEnum


class RationaleOrigin(StrEnum):
    """Who wrote the explanation stored with a question. A question without one has no origin."""

    MODEL = "model"
    DICTIONARY = "dictionary"
    LEARNER = "learner"
