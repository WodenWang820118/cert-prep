"""Whether the words of a recording are Chinese, and whether an answer is a translation."""

from __future__ import annotations

import pytest

from cert_prep_backend.source_library.domain.transcript_translation import (
    is_chinese,
    is_translation,
)


@pytest.mark.parametrize(
    ("source", "answer", "expected"),
    [
        ("もう一度言ってください。", "請再說一次。", True),
        ("もう一度言ってください。", "", False),
        ("もう一度言ってください。", "もう一度言ってください。", False),
        ("もう一度言ってください。", "もう一度、言って下さい", False),
        ("駅の本屋へ行きました。", "我去了車站的「ほんや」書店。", True),
        ("Say it again.", " Say it again. ", False),
        ("Say it again.", "請再說一次。", True),
    ],
)
def test_words_that_come_back_as_they_were_are_no_translation(
    source: str, answer: str, expected: bool
) -> None:
    assert is_translation(answer, of=source) is expected


@pytest.mark.parametrize(
    ("words", "expected"),
    [
        (["請再說一次。"], True),
        (["请再说一次。"], True),
        (["日語的「ありがとう」是謝謝的意思。", "這一句請大家再跟著我念一次。"], True),
        # Without kana the second one could be Chinese; the recording says that it is not.
        (["手紙を書きます。", "勉強"], False),
        (["Say it again."], False),
        ([], False),
    ],
)
def test_the_language_is_that_of_the_whole_recording(words: list[str], expected: bool) -> None:
    assert is_chinese("\n".join(words)) is expected
