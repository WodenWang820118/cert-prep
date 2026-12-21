from cert_prep_backend.authoring.domain.models import SourceChunk
from cert_prep_backend.authoring.infrastructure.placeholder_question_writer import (
    PlaceholderQuestionWriter,
)


def test_every_placeholder_question_has_what_the_app_needs_to_show_it() -> None:
    chunks = [
        SourceChunk(id="chunk-1", page_number=1, text="First concept."),
        SourceChunk(id="chunk-2", page_number=None, text="Second concept.", locator_kind="time"),
        SourceChunk(id="chunk-3", page_number=3, text="Third concept."),
    ]

    questions = PlaceholderQuestionWriter().write_questions(chunks, limit=2)

    assert [question.source_question_number for question in questions] == ["1", "2"]
    for question in questions:
        assert question.answer in question.choices
        assert question.rationale
        assert question.source_excerpt
