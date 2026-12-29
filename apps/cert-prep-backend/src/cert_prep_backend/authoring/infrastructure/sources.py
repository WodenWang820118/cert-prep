"""Source Library as the source of chunks for question generation."""

from __future__ import annotations

import logging

from cert_prep_backend.authoring.domain.models import SourceChunk, to_source_chunk
from cert_prep_backend.authoring.domain.exam_chunks import chunks_with_exam_content
from cert_prep_backend.source_library.application import use_cases as source_library
from cert_prep_backend.source_library.application.ports import SourceRepository

_LOGGER = logging.getLogger(__name__)


class SourceLibraryQuestionSources:
    """Reads chunks through Source Library's use cases."""

    def __init__(self, sources: SourceRepository) -> None:
        self._sources = sources

    def chunks_of(self, project_id: str, source_id: str) -> list[SourceChunk]:
        chunks = chunks_with_exam_content(
            [
                to_source_chunk(chunk)
                for chunk in source_library.list_chunks(self._sources, project_id, source_id)
            ]
        )
        if not chunks:
            return chunks
        # Counts only, never source or question text: exam papers can be private.
        questions = chunks[0].questions
        if questions is not None and (questions.questions or questions.unreadable):
            _LOGGER.info(
                "Read %d questions from the pages; not certain and left out, by reason: %s",
                len(questions.questions),
                dict(questions.unreadable),
            )
        missing = chunks[0].passages.missing_counts()
        if missing:
            _LOGGER.info(
                "%d of %d questions about a passage have none, by reason: %s",
                sum(missing.values()),
                len(chunks[0].passages.questions),
                missing,
            )
        return chunks

    def chunk(self, project_id: str, source_id: str, chunk_id: str) -> SourceChunk:
        return to_source_chunk(
            source_library.view_chunk(self._sources, project_id, source_id, chunk_id)
        )

    def chunk_with_exam_content(
        self, project_id: str, source_id: str, chunk_id: str
    ) -> SourceChunk:
        chunks = self.chunks_of(project_id, source_id)
        found = next((chunk for chunk in chunks if chunk.id == chunk_id), None)
        # Without it, the lookup of the chunk alone says what is missing.
        return found if found is not None else self.chunk(project_id, source_id, chunk_id)
