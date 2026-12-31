"""The parts in which a model is asked for the questions of a page that is too long for one prompt.

A page does not tell for certain where a question ends, so nothing is cut there. Two parts have
more text in common than a question is long. One that begins near the start of the common text is
whole in the first part, where the next one can have lost its beginning. One that begins later is
whole in the next part, where the first one can have lost its last choices.
"""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import replace
from itertools import accumulate, takewhile
import unicodedata

from cert_prep_backend.authoring.domain.models import PagePart, QuestionSuggestion, SourceChunk
from cert_prep_backend.authoring.domain.question_text import characters, choice_texts, places_of

# What limits a prompt is the reply: it repeats every question with its choices, twice in part, and
# explains it. That took up to 2.8 tokens for one of the page. A reply has room for 4 096 tokens,
# but from about 3 000 on the model shortens questions and leaves out others. These are 4 000
# characters of English and 2 400 of Japanese or Chinese.
MAX_PAGE_PART_TOKENS = 1_080
# Measured with the study model.
_TOKENS_OF_100_CHARACTERS = 27
_TOKENS_OF_100_WIDE_CHARACTERS = 45
_COMMON_CHARS = 1_200
# So a question with its choices is whole up to a length of 1 000.
_START_OF_THE_COMMON_TEXT = 200


def page_parts(chunk: SourceChunk) -> list[SourceChunk]:
    """The page, or the page once for each of its parts."""

    text = chunk.raw_or_text().strip()
    if len(start_for_one_prompt(text)) == len(text):
        return [chunk]
    return [replace(chunk, part=part) for part in _parts(chunk.raw_or_text())]


def start_for_one_prompt(text: str) -> str:
    """As much of the text as one prompt can ask about."""

    tokens = accumulate(
        _TOKENS_OF_100_WIDE_CHARACTERS
        if unicodedata.east_asian_width(character) in "WF"
        else _TOKENS_OF_100_CHARACTERS
        for character in text
    )
    fitting = takewhile(lambda hundredths: hundredths <= MAX_PAGE_PART_TOKENS * 100, tokens)
    return text[: sum(1 for _ in fitting)]


def _parts(text: str) -> Iterator[PagePart]:
    start = index = questions_from = 0
    while len(shown := start_for_one_prompt(text[start:])) < len(text) - start:
        end = _line_start(text, start + len(shown), after=start + _COMMON_CHARS)
        next_start = _line_start(text, end - _COMMON_CHARS, after=start)
        questions_to = next_start + _START_OF_THE_COMMON_TEXT
        yield PagePart(index, start, end, questions_from, questions_to)
        start, index, questions_from = next_start, index + 1, questions_to
    yield PagePart(index, start, len(text), questions_from, len(text))


def _line_start(text: str, at_most: int, *, after: int) -> int:
    """Where the last line up to this place starts; the place itself within a very long line."""

    start = text.rfind("\n", after, at_most) + 1
    return start if start > after else at_most


def is_of_another_part(question: QuestionSuggestion, chunk: SourceChunk) -> bool:
    """Whether the question begins where another part has it whole, and this one perhaps not. Of a
    stem that the page has more than once the place counts behind which its choices stand. When
    that does not tell, every place does."""

    part = chunk.part
    if part is None:
        return False
    text = chunk.raw_or_text()
    places = places_of(question.question, text) or places_of(question.source_excerpt, text)
    if len(places) > 1:
        ends = [start for start, _ in places[1:]] + [len(text)]
        places = [
            place
            for place, end in zip(places, ends, strict=True)
            if _has_choices(text[place[1] : end], question.choices)
        ] or places
    return any(
        not part.questions_from <= start < part.questions_to
        for start, _ in places
        if part.start <= start < part.end
    )


def _has_choices(text: str, choices: Sequence[str]) -> bool:
    text = characters(text).casefold()
    return all(characters(choice_texts(choice)[1]).casefold() in text for choice in choices)
