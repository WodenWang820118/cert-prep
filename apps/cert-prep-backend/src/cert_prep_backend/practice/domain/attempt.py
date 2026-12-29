"""The PracticeAttempt aggregate: one graded answer to one question of a session."""

from __future__ import annotations

from dataclasses import dataclass, replace


def answer_matches_key(selected_answer: str, correct_answer: str | None) -> bool:
    """An attempt is correct when its selected answer matches the key."""

    return selected_answer == correct_answer


@dataclass(frozen=True, slots=True)
class HelpBeforeAnswer:
    """What had helped the learner with a question before the answer."""

    choice_removed: bool = False
    # By a look at the answer earlier that day.
    answer_shown: bool = False


NO_HELP = HelpBeforeAnswer()


@dataclass(frozen=True, slots=True)
class AnswerLook:
    """The learner looked at the answer of a mistake without answering; the last time."""

    question_id: str
    looked_at: str


@dataclass(frozen=True, slots=True)
class PracticeAttempt:
    id: str
    session_id: str
    project_id: str
    question_id: str
    selected_answer: str
    is_correct: bool
    created_at: str
    # Whether a wrong choice was removed before the answer; None for an attempt from before
    # that was recorded, when one right answer still cleared a mistake.
    choice_removed: bool | None = None
    # Whether the learner had looked at the answer earlier that day; None for an attempt from
    # before that was recorded, when a day on which the answer was shown could still count.
    answer_shown: bool | None = None

    def regraded(self, correct_answer: str | None) -> PracticeAttempt:
        """This attempt graded again against a key. Unchanged attempts stay the same object."""

        is_correct = answer_matches_key(self.selected_answer, correct_answer)
        if is_correct == self.is_correct:
            return self
        return replace(self, is_correct=is_correct)
