"""Which failures of a generation call are worth retrying or skipping, and how they are shown."""

from __future__ import annotations

import re

_TIME_OUT_MARKERS = ("timed out", "timeout")
# Ollama's own words name the model; the check before a call does not.
_MISSING_MODEL = re.compile(r"\bmodel (?:['\"][^'\"]*['\"] )?not found\b")


def short_error(exc: Exception) -> str:
    return short_error_text(str(exc) or exc.__class__.__name__)


def short_error_text(value: str) -> str:
    return " ".join(value.split())[:240]


def is_missing_model_error(exc: Exception) -> bool:
    return _MISSING_MODEL.search(short_error(exc).lower()) is not None


def is_time_out_error(exc: Exception) -> bool:
    error = short_error(exc).lower()
    return any(marker in error for marker in _TIME_OUT_MARKERS)


def is_non_fatal_generation_error(exc: Exception) -> bool:
    error = short_error(exc).lower()
    return any(
        marker in error
        for marker in (
            "invalid json",
            "unreadable response",
            "non-object json response",
            *_TIME_OUT_MARKERS,
            # Ollama aborts a model that keeps repeating itself; only this call's page is lost.
            "token repeat limit",
        )
    )

