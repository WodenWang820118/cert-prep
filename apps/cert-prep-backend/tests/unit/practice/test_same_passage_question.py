"""One more question from the passage of a mistake."""

from __future__ import annotations

from dataclasses import replace

from cert_prep_backend.practice.domain import (
    AnsweredQuestion,
    PracticeAttempt,
    PracticeQuestion,
    same_passage_question,
)


def _question(question_id: str, **fields) -> PracticeQuestion:
    return replace(
        PracticeQuestion(
            id=question_id,
            question=f"{question_id}?",
            choices=("A", "B"),
            correct_answer="A",
            citation_page=3,
            source_id="book",
        ),
        **fields,
    )


def _history(*question_ids: str) -> list[AnsweredQuestion]:
    """Answers to these questions, the last one made first."""

    return [
        AnsweredQuestion(
            attempt=PracticeAttempt(
                id=f"attempt-{index}",
                session_id="session",
                project_id="project",
                question_id=question_id,
                selected_answer="A",
                is_correct=True,
                created_at="2027-03-01T00:00:00+00:00",
            ),
            question=_question(question_id),
        )
        for index, question_id in enumerate(question_ids)
    ]


MISTAKE = _question("mistake")


def _found(*candidates: PracticeQuestion, history=(), excluded=(), mistake=MISTAKE) -> str | None:
    found = same_passage_question(mistake, candidates, history, excluded_ids=excluded)
    return None if found is None else found.question.id


def test_a_question_never_answered_comes_first_then_the_one_answered_longest_ago() -> None:
    often, old, new = _question("often"), _question("old"), _question("new")
    history = _history("often", "old", "often")

    assert _found(often, old, new, history=history) == "new"
    assert _found(often, old, history=history) == "old"
    assert _found(new, _question("newer")) == "new"


def test_the_mistake_itself_and_excluded_questions_are_not_asked() -> None:
    assert _found(MISTAKE) is None
    assert _found(_question("asked"), excluded=("asked",)) is None


def test_another_page_another_source_or_no_page_is_another_passage() -> None:
    others = (
        _question("page", citation_page=4),
        _question("source", source_id="other"),
        _question("none", citation_page=None, source_excerpt="Excerpt."),
    )
    assert _found(*others) is None
    # Without a page nothing says where in the source two questions belong.
    placeless = _question("mistake", citation_page=None, source_excerpt="Excerpt.")
    assert _found(*others, mistake=placeless) is None
    assert _found(_question("any", source_id=None), mistake=_question("mistake", source_id=None)) is None


def test_a_question_about_the_same_text_comes_before_one_on_the_same_page() -> None:
    mistake = _question("mistake", passage="The text.")
    next_page = _question("next page", citation_page=4, passage="The text.")
    other_text = _question("other text", passage="Another text.")
    history = _history("next page")

    assert _found(other_text, next_page, history=history, mistake=mistake) == "next page"
    assert _found(other_text, mistake=mistake) == "other text"
    # In another source the same words are another passage.
    elsewhere = _question("elsewhere", source_id="other", passage="The text.")
    assert _found(elsewhere, mistake=mistake) is None


def test_white_space_alone_is_no_passage() -> None:
    mistake = _question("mistake", passage=" \n")
    assert not mistake.has_same_passage(_question("other", passage=" \n"))
    assert _found(_question("next page", citation_page=4, passage=" \n"), mistake=mistake) is None


def test_the_passage_of_a_recording_is_its_time_range() -> None:
    def spoken(question_id: str, start: int, end: int) -> PracticeQuestion:
        return _question(
            question_id,
            citation_page=None,
            source_excerpt="What was said.",
            citation_start_ms=start,
            citation_end_ms=end,
        )

    mistake = spoken("mistake", 0, 4000)

    assert _found(spoken("later", 4000, 9000), mistake=mistake) is None
    assert _found(spoken("later", 4000, 9000), spoken("same", 0, 4000), mistake=mistake) == "same"


def test_a_question_that_cannot_be_practised_is_not_offered() -> None:
    assert _found(_question("open", correct_answer=None)) is None
    assert _found(_question("unexplained", rationale=None)) == "unexplained"
