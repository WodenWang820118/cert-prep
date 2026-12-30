"""Translating the transcript of a recording into Traditional Chinese, one chunk at a time."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from functools import partial
import logging
from sqlite3 import Connection

from cert_prep_backend.platform.database import Database
from cert_prep_backend.platform.errors import (
    LanguageModelUnavailable,
    SourceProcessingCanceledError,
)
from cert_prep_backend.source_library.application.errors import TranslationUnusable
from cert_prep_backend.source_library.application.ports import TraditionalChineseTranslator
from cert_prep_backend.source_library.domain.source import SourceChunk
from cert_prep_backend.source_library.domain.transcript_translation import (
    is_chinese,
    is_translation,
)
from cert_prep_backend.source_library.infrastructure import chunks, operations, sources

logger = logging.getLogger(__name__)
# One text can be too much for a model; after so many in a row nobody answers, and each
# further one could wait for its time-out.
_UNANSWERED_IN_A_ROW = 3


@dataclass(frozen=True, slots=True)
class _Recording:
    """A stored recording and how its words become Traditional Chinese."""

    project_id: str
    source_id: str
    language_hint: str
    chunk_ids: tuple[str, ...]
    is_chinese: bool

    @classmethod
    def load(cls, db: Database, project_id: str, source_id: str) -> _Recording:
        source = sources.get_source(db, project_id, source_id)
        stored = chunks.list_chunks(db, project_id, source_id)
        return cls(
            project_id,
            source_id,
            source.language_hint,
            tuple(chunk.id for chunk in stored),
            is_chinese("\n".join(chunk.text for chunk in stored)),
        )

    def translation_of(self, text: str, translator: TraditionalChineseTranslator) -> str | None:
        """None when the model's answer is no translation."""

        if self.is_chinese:
            return translator.in_traditional_characters(text)
        answer = translator.translate(text, source_language=self.language_hint)
        return answer if is_translation(answer, of=text) else None


class _QuestionsToModel:
    """Asks for one chunk after the other, and notices when nobody answers any more."""

    def __init__(self, recording: _Recording, translator: TraditionalChineseTranslator) -> None:
        self._recording = recording
        self._translator = translator
        self._unanswered = 0

    def ask(self, chunk: SourceChunk) -> str | None:
        """None when this chunk got no translation; LanguageModelUnavailable when asking for the
        others is of no use."""

        try:
            translation = self._recording.translation_of(chunk.text, self._translator)
        except LanguageModelUnavailable:
            raise
        except Exception as error:
            self._unanswered += 1
            # The error's own text can quote the words of the recording.
            logger.warning("Chunk %s stays untranslated: %s", chunk.id, type(error).__name__)
            if self._unanswered == _UNANSWERED_IN_A_ROW:
                raise LanguageModelUnavailable(
                    f"The model left {self._unanswered} segments in a row without an answer."
                ) from error
            return None
        self._unanswered = 0
        return translation


class SourceChunkTranslator:
    """Translates a recording's transcript chunks with the injected text translator."""

    def __init__(
        self,
        db: Database,
        *,
        translator: Callable[[], TraditionalChineseTranslator],
        batch_translator: Callable[[], TraditionalChineseTranslator],
    ) -> None:
        self._db = db
        self._translator = translator
        self._batch_translator = batch_translator

    def translate_chunk(self, project_id: str, source_id: str, chunk_id: str) -> SourceChunk:
        chunk = chunks.get_chunk(self._db, project_id, source_id, chunk_id)
        recording = _Recording.load(self._db, project_id, source_id)
        translation = recording.translation_of(chunk.text, self._translator())
        if translation is None:
            raise TranslationUnusable("The model did not translate this segment.")
        self._store(recording, chunk, translation, ensure_wanted=_always_wanted)
        self._reconcile(recording)
        return chunks.get_chunk(self._db, project_id, source_id, chunk_id)

    def translate_stale_chunks(self, project_id: str, source_id: str) -> list[SourceChunk]:
        recording = _Recording.load(self._db, project_id, source_id)
        try:
            translated = self._translate_each(
                recording, should_cancel=lambda: False, ensure_wanted=_always_wanted
            )
        finally:
            if recording.chunk_ids:
                self._reconcile(recording)
        return [
            chunks.get_chunk(self._db, project_id, source_id, chunk_id) for chunk_id in translated
        ]

    def translate_transcript(
        self,
        project_id: str,
        source_id: str,
        *,
        operation_id: str,
        should_cancel: Callable[[], bool],
    ) -> None:
        try:
            self._translate_each(
                _Recording.load(self._db, project_id, source_id),
                should_cancel=should_cancel,
                ensure_wanted=partial(
                    operations.ensure_translating_in_connection,
                    project_id=project_id,
                    operation_id=operation_id,
                    source_id=source_id,
                ),
            )
        except LanguageModelUnavailable as error:
            logger.warning(
                "The transcript of source %s stays without a full translation: %s",
                source_id,
                error,
            )

    def _translate_each(
        self,
        recording: _Recording,
        *,
        should_cancel: Callable[[], bool],
        ensure_wanted: Callable[[Connection], None],
    ) -> list[str]:
        """Stores each translation as it comes; the ids of the chunks that have a new one."""

        translator = self._batch_translator()
        questions = _QuestionsToModel(recording, translator)
        translated: list[str] = []
        try:
            for chunk_id in recording.chunk_ids:
                _raise_if_canceled(should_cancel)
                # As it is now: the learner may have corrected or translated it meanwhile.
                chunk = chunks.get_chunk(
                    self._db, recording.project_id, recording.source_id, chunk_id
                )
                translation = questions.ask(chunk) if chunk.translation_stale else None
                _raise_if_canceled(should_cancel)
                if translation is not None and self._store(
                    recording, chunk, translation, ensure_wanted=ensure_wanted
                ):
                    translated.append(chunk_id)
        finally:
            translator.release_resources()
        return translated

    def _store(
        self,
        recording: _Recording,
        chunk: SourceChunk,
        translation: str,
        *,
        ensure_wanted: Callable[[Connection], None],
    ) -> bool:
        """Of a text that was corrected while it was translated, nothing is stored."""

        with self._db.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            ensure_wanted(connection)
            return chunks.compare_and_set_chunk_translation(
                connection,
                project_id=recording.project_id,
                source_id=recording.source_id,
                chunk_id=chunk.id,
                translated_text=translation,
                expected_source_revision=chunk.source_revision,
            )

    def _reconcile(self, recording: _Recording) -> None:
        chunks.reconcile_source_translation_status(
            self._db, project_id=recording.project_id, source_id=recording.source_id
        )


def _always_wanted(_connection: Connection) -> None:
    """The learner asked for it with a button, which has no operation to stop."""


def _raise_if_canceled(should_cancel: Callable[[], bool]) -> None:
    if should_cancel():
        raise SourceProcessingCanceledError("Document translation was canceled.")
