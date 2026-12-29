"""Questions about the same passage: asked together, and one more to try after a mistake."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from dataclasses import dataclass

from cert_prep_backend.practice.domain.session import PracticeQuestion
from cert_prep_backend.practice.domain.wrong_answer import AnsweredQuestion


def passages_together(
    questions: Sequence[PracticeQuestion], source_order: Sequence[str]
) -> tuple[PracticeQuestion, ...]:
    """These questions, those about one passage one after another in the order of the source.

    They stand where the first of them stood. A question that is no longer in the source comes
    after the others of its passage.
    """

    place = {question_id: index for index, question_id in enumerate(source_order)}
    asked: dict[tuple[str | None, str], list[PracticeQuestion]] = {}
    for question in questions:
        about = (question.passage or "").strip() or question.id
        asked.setdefault((question.source_id, about), []).append(question)
    return tuple(
        question
        for about_one in asked.values()
        for question in sorted(
            about_one, key=lambda question: place.get(question.id, len(source_order))
        )
    )


@dataclass(frozen=True, slots=True)
class OneMoreQuestion:
    """One more question to try after a mistake: about the same passage, or only from the same page
    or part of the recording."""

    question: PracticeQuestion
    has_same_passage: bool


def same_passage_question(
    question: PracticeQuestion,
    candidates: Sequence[PracticeQuestion],
    history: Sequence[AnsweredQuestion],
    *,
    excluded_ids: Collection[str],
) -> OneMoreQuestion | None:
    """Another playable question that cites the passage of this one, or None.

    One about the same text comes before one that is only on the same page. Then one never
    answered comes first, then the one answered longest ago; between equals the order of the
    candidates decides. The history is newest first.
    """

    answers_since: dict[str, int] = {}
    for position, answered in enumerate(history):
        answers_since.setdefault(answered.attempt.question_id, position)
    others = [
        candidate
        for candidate in candidates
        if candidate.id != question.id
        and candidate.id not in excluded_ids
        and candidate.is_playable()
        and candidate.cites_same_passage(question)
    ]
    if not others:
        return None
    found = max(
        others,
        key=lambda candidate: (
            candidate.has_same_passage(question),
            answers_since.get(candidate.id, len(history)),
        ),
    )
    return OneMoreQuestion(found, has_same_passage=found.has_same_passage(question))
