"""Question: a learner's correction changes only what they give, and a cited source names
both its source and its chunk."""

from __future__ import annotations

from dataclasses import replace

import pytest

from cert_prep_backend.authoring.domain.question import QuestionEdit, NewQuestion, Question
from cert_prep_backend.platform.errors import ValidationError

CREATED = "2026-10-27T00:00:00+00:00"
EDITED = "2026-10-27T01:00:00+00:00"


def _question() -> Question:
    return Question(
        id="authored_question",
        project_id="project",
        source_id="document",
        chunk_id="chunk",
        question="Which control limits access?",
        choices=("Least privilege", "Open shares"),
        answer="Least privilege",
        answer_key_source="source",
        rationale="Only needed access.",
        rationale_origin="dictionary",
        citation_page=2,
        citation_locator_kind="page",
        citation_start_ms=None,
        citation_end_ms=None,
        source_excerpt="Least privilege applies.",
        confidence=0.75,
        source_order=3,
        source_question_number="7",
        item_kind="vocabulary_single",
        group_key=None,
        group_prompt=None,
        passage=None,
        created_at=CREATED,
        updated_at=CREATED,
    )


def test_an_edit_changes_only_the_fields_given() -> None:
    edited = _question().edited(QuestionEdit(question="Which control?", choices=["A", "B"]), now=EDITED)

    assert (edited.question, edited.choices) == ("Which control?", ("A", "B"))
    assert edited.answer == "Least privilege"
    assert edited.rationale == "Only needed access."
    assert edited.updated_at == EDITED


@pytest.mark.parametrize(
    "field",
    [
        "answer",
        "rationale",
        "citation_page",
        "source_excerpt",
        "confidence",
        "source_order",
        "source_question_number",
        "group_key",
        "group_prompt",
        "passage",
    ],
)
def test_none_clears_a_field_that_may_be_without_a_value(field: str) -> None:
    question = replace(
        _question(), group_key="group", group_prompt="Read the text.", passage="The text."
    )
    assert getattr(question, field) is not None

    edited = question.edited(QuestionEdit(**{field: None}), now=EDITED)

    assert getattr(edited, field) is None
    if field in {"answer", "rationale"}:
        assert edited.rationale_origin is None
    else:
        assert (edited.rationale, edited.rationale_origin) == ("Only needed access.", "dictionary")


@pytest.mark.parametrize("origin", ["dictionary", "model"])
def test_another_answer_takes_an_explanation_along_that_the_learner_did_not_write(origin: str) -> None:
    question = replace(_question(), rationale_origin=origin)

    for edit in (
        QuestionEdit(answer="Open shares"),
        # The editor sends the explanation back as it was, trimmed.
        QuestionEdit(answer="Open shares", rationale=" Only needed access."),
        QuestionEdit(answer=None),
    ):
        edited = question.edited(edit, now=EDITED)
        assert (edited.rationale, edited.rationale_origin) == (None, None)

    same_answer = question.edited(QuestionEdit(answer=" Least privilege "), now=EDITED)
    assert (same_answer.rationale, same_answer.rationale_origin) == ("Only needed access.", origin)
    rewritten = question.edited(QuestionEdit(answer="Open shares", rationale="Mine."), now=EDITED)
    assert (rewritten.rationale, rewritten.rationale_origin) == ("Mine.", "learner")


def test_the_learners_own_explanation_stays_with_another_answer() -> None:
    question = replace(_question(), rationale_origin="learner")

    edited = question.edited(QuestionEdit(answer="Open shares"), now=EDITED)

    assert (edited.rationale, edited.rationale_origin) == ("Only needed access.", "learner")


@pytest.mark.parametrize("source", ["ai_inferred", "source"])
def test_only_another_answer_makes_the_answer_the_learners(source: str) -> None:
    question = replace(_question(), answer_key_source=source)

    for same_answer in (
        QuestionEdit(question="Which control limits the access?"),
        # The editor sends the answer back as it was, trimmed.
        QuestionEdit(question="Corrected?", answer=" Least privilege "),
    ):
        assert question.edited(same_answer, now=EDITED).answer_key_source == source
    for other_answer in (QuestionEdit(answer="Open shares"), QuestionEdit(answer=None)):
        assert question.edited(other_answer, now=EDITED).answer_key_source == "manual"


def test_a_corrected_spelling_of_the_right_choice_is_no_other_answer() -> None:
    question = replace(_question(), answer_key_source="ai_inferred", rationale_origin="model")
    spelled = "Least privileges"

    edited = question.edited(QuestionEdit(choices=[spelled, "Open shares"], answer=spelled), now=EDITED)

    assert (edited.answer, edited.answer_key_source) == (spelled, "ai_inferred")
    assert (edited.rationale, edited.rationale_origin) == ("Only needed access.", "model")


@pytest.mark.parametrize(
    ("choices", "answer"),
    [
        (["Open shares", "Least privilege"], "Open shares"),
        (["Least privileges", "Open shares"], "Open shares"),
        (["Least privilege", "Open share"], "Open share"),
        (["Encryption", "Least privilege"], "Encryption"),
        (["Encryption", "Open shares", "Firewalls"], "Encryption"),
    ],
)
def test_the_answer_is_another_when_it_is_not_the_same_choice(choices: list[str], answer: str) -> None:
    question = replace(_question(), answer_key_source="ai_inferred")

    edited = question.edited(QuestionEdit(choices=choices, answer=answer), now=EDITED)

    assert edited.answer_key_source == "manual"


def test_an_answer_that_is_given_or_taken_away_is_another_one() -> None:
    question = replace(_question(), answer_key_source="ai_inferred")
    open_question = replace(question, choices=("Least privilege", ""), answer=None)

    given = open_question.edited(
        QuestionEdit(choices=["Least privilege", "Open shares"], answer="Open shares"), now=EDITED
    )
    taken = question.edited(QuestionEdit(choices=["", "Open shares"], answer=None), now=EDITED)

    assert (given.answer_key_source, taken.answer_key_source) == ("manual", "manual")


def test_a_source_of_the_answer_that_is_named_is_taken() -> None:
    question = replace(_question(), answer_key_source="ai_inferred")

    edited = question.edited(QuestionEdit(answer_key_source="manual"), now=EDITED)

    assert edited.answer_key_source == "manual"


def test_an_edit_keeps_the_source_status_and_creation_time() -> None:
    authored_question = _question()

    edited = authored_question.edited(QuestionEdit(answer="Open shares", answer_key_source="manual"), now=EDITED)

    assert (edited.source_id, edited.chunk_id, edited.citation_locator_kind) == (
        "document",
        "chunk",
        "page",
    )
    assert edited.created_at == CREATED
    assert authored_question.answer == "Least privilege"


def test_an_empty_edit_only_touches_the_update_time() -> None:
    authored_question = _question()

    assert authored_question.edited(QuestionEdit(), now=EDITED) == Question(
        **{**{field: getattr(authored_question, field) for field in authored_question.__slots__}, "updated_at": EDITED}
    )


@pytest.mark.parametrize(
    ("source_id", "chunk_id"),
    [("document", None), (None, "chunk")],
)
def test_a_cited_source_names_both_source_and_chunk(
    source_id: str | None, chunk_id: str | None
) -> None:
    authored_question = NewQuestion(question="Q?", source_id=source_id, chunk_id=chunk_id)

    assert authored_question.cites_a_source
    with pytest.raises(ValidationError, match="must be provided together"):
        authored_question.ensure_source_is_complete()


@pytest.mark.parametrize(
    ("source_id", "chunk_id", "cites"),
    [(None, None, False), ("document", "chunk", True)],
)
def test_a_question_without_or_with_a_whole_source_is_complete(
    source_id: str | None, chunk_id: str | None, cites: bool
) -> None:
    authored_question = NewQuestion(question="Q?", source_id=source_id, chunk_id=chunk_id)

    authored_question.ensure_source_is_complete()
    assert authored_question.cites_a_source is cites


def test_a_new_question_defaults_to_a_manual_answer_key() -> None:
    authored_question = NewQuestion(choices=["A", "B"])

    assert authored_question.answer_key_source == "manual"
    assert authored_question.choices == ("A", "B")


@pytest.mark.parametrize(
    ("before", "after", "is_shared"),
    [
        ("The text.", "The corrected text.", True),
        ("The text.", "The text.", False),
        # One question gets a passage or loses it; that says nothing about the others.
        ("The text.", None, False),
        (None, "The text.", False),
    ],
)
def test_only_a_correction_of_the_passage_is_one_for_the_whole_group(
    before: str | None, after: str | None, is_shared: bool
) -> None:
    question = replace(_question(), group_key="group", source_id="source", passage=before)
    edited = question.edited(QuestionEdit(passage=after), now=EDITED)

    assert question.shares_corrected_passage(edited) is is_shared
    assert not replace(question, group_key=None).shares_corrected_passage(edited)
    assert not replace(question, source_id=None).shares_corrected_passage(edited)


def test_a_passage_that_goes_to_another_group_with_its_question_stays_out_of_the_former_one() -> None:
    question = replace(_question(), group_key="group", source_id="source", passage="The text.")
    edited = question.edited(QuestionEdit(group_key="other", passage="Another text."), now=EDITED)

    assert (edited.group_key, edited.passage) == ("other", "Another text.")
    assert not question.shares_corrected_passage(edited)


def test_a_question_leaves_its_group_with_a_passage_that_the_learner_adds() -> None:
    question = replace(_question(), group_key="group", source_id="source")

    # The editor can send the group back as it was.
    for edit in (QuestionEdit(passage="Mine."), QuestionEdit(passage="Mine.", group_key="group")):
        assert question.edited(edit, now=EDITED).group_key is None
    chosen = question.edited(QuestionEdit(passage="Mine.", group_key="other"), now=EDITED)
    assert chosen.group_key == "other"
    for edit in (QuestionEdit(question="Which?"), QuestionEdit(passage=" ")):
        assert question.edited(edit, now=EDITED).group_key == "group"


def test_an_empty_passage_is_none() -> None:
    question = replace(_question(), passage="The text.")

    assert question.edited(QuestionEdit(passage=" \n"), now=EDITED).passage is None
