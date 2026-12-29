"""One more question from the same passage, to try after a mistake."""

from __future__ import annotations

from collections.abc import Collection, Sequence

from cert_prep_backend.practice.domain.session import PracticeQuestion
from cert_prep_backend.practice.domain.wrong_answer import AnsweredQuestion


def same_passage_question(
    question: PracticeQuestion,
    candidates: Sequence[PracticeQuestion],
    history: Sequence[AnsweredQuestion],
    *,
    excluded_ids: Collection[str],
) -> PracticeQuestion | None:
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
    return max(
        others,
        key=lambda candidate: (
            candidate.has_same_passage(question),
            answers_since.get(candidate.id, len(history)),
        ),
        default=None,
    )
