"""The questions a source has already, so that generating again brings the others.

The question parser reads a question in the same way every time. A model does not: it writes a
blank or a choice label differently, or leaves out a part of the stem. And the learner may have
corrected any field. A question is known when enough of it is the same.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from typing import Protocol

from cert_prep_backend.authoring.domain.models import QuestionSuggestion
from cert_prep_backend.authoring.domain.question_text import (
    characters,
    choice_texts,
    number_in,
)


class _SourceQuestion(Protocol):
    """A stored question or one that is still to be stored."""

    @property
    def chunk_id(self) -> str | None: ...
    @property
    def question(self) -> str: ...
    @property
    def choices(self) -> Sequence[str]: ...
    @property
    def source_question_number(self) -> str | None: ...
    @property
    def source_excerpt(self) -> str | None: ...


@dataclass(frozen=True, slots=True)
class _KnownQuestion:
    number: int | str | None
    stem: str
    choices: tuple[frozenset[str], ...]
    excerpt: str

    @classmethod
    def of(cls, question: _SourceQuestion) -> _KnownQuestion:
        number = (question.source_question_number or "").strip()
        return cls(
            number=number_in(number) or number or None,
            stem=_compared(question.question),
            choices=tuple(
                frozenset(filter(None, map(_compared, choice_texts(choice))))
                for choice in question.choices
            ),
            excerpt=_compared(question.source_excerpt or ""),
        )

    def is_the_same(self, other: _KnownQuestion) -> bool:
        """Whether both are one question of their page. The same stem alone does not tell: papers
        ask the same about several texts."""

        if self.number is not None and self.number == other.number:
            return True
        if self.number is not None and other.number is not None:
            return self._shares_choices(other) and (
                self.stem == other.stem or self.excerpt == other.excerpt
            )
        if self.stem == other.stem:
            return self._shares_choices(other) or self.excerpt == other.excerpt
        # No stem is a part of every other one.
        return bool(self.stem and other.stem) and self._shares_choices(other) and (
            self.stem in other.stem
            or other.stem in self.stem
            or self._has_the_printed_stem_of(other)
            or other._has_the_printed_stem_of(self)
            or self._puts_differently(other)
        )

    def _shares_choices(self, other: _KnownQuestion) -> bool:
        """Whether more than half of the choices are the same, with or without their labels."""

        shared = sum(any(one & text for text in other.choices) for one in self.choices)
        return shared * 2 > max(len(self.choices), len(other.choices))

    def _has_the_printed_stem_of(self, other: _KnownQuestion) -> bool:
        """Whether this one stands where the other does, with a stem that was changed since. An
        excerpt with both stems is about two questions."""

        return other.stem in self.excerpt and self.stem not in self.excerpt


    def _puts_differently(self, other: _KnownQuestion) -> bool:
        """Whether a model asked the same in other words. Two statements to be judged true or
        false can share their excerpt and choices, and so can two questions printed in it."""

        has_both_stems = self.stem in self.excerpt and other.stem in self.excerpt
        return len(self.choices) > 2 and self.excerpt == other.excerpt and not has_both_stems


class KnownQuestions:
    """The questions of one source by their chunk."""

    def __init__(self, questions: Iterable[_SourceQuestion] = ()) -> None:
        self._by_chunk: defaultdict[str | None, list[_KnownQuestion]] = defaultdict(list)
        for question in questions:
            self._by_chunk[question.chunk_id].append(_KnownQuestion.of(question))

    def take_new(
        self, suggestions: Iterable[QuestionSuggestion], limit: int | None = None
    ) -> list[QuestionSuggestion]:
        """The first questions that are not known, in their order. They are known from then on."""

        new: list[QuestionSuggestion] = []
        for suggestion in suggestions:
            if limit is not None and len(new) >= limit:
                break
            if not self.knows(suggestion):
                self._by_chunk[suggestion.chunk_id].append(_KnownQuestion.of(suggestion))
                new.append(suggestion)
        return new

    def knows(self, suggestion: QuestionSuggestion) -> bool:
        question = _KnownQuestion.of(suggestion)
        of_the_chunk = self._by_chunk.get(suggestion.chunk_id, ())
        return any(question.is_the_same(known) for known in of_the_chunk)

    def count_in(self, chunk_ids: Collection[str]) -> int:
        return sum(len(self._by_chunk.get(chunk_id, ())) for chunk_id in chunk_ids)


def _compared(text: str) -> str:
    # "_" is how text recognition and models write a blank.
    compact = characters(text)
    return (compact.replace("_", "") or compact).casefold()
