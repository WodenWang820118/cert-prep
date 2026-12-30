"""Importing a recording: its transcript is stored first and never depends on the translation,
which follows part by part and can miss, fail, be canceled or be interrupted."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from sqlite3 import OperationalError

from fastapi.testclient import TestClient
import httpx
import pytest

from capture_runtime_client import CaptureOperation, RawCapture
from cert_prep_backend.ai_providers.application.traditional_chinese import to_traditional
from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.config import Settings
from cert_prep_backend.platform.errors import LanguageModelUnavailable
from cert_prep_backend.source_library.application import use_cases as source_library
from cert_prep_backend.source_library.infrastructure.audio import SourceChunkTranslator
from conftest import AUTH_TOKEN, minimal_audio
from source_test_helpers import _create_project
from source_test_llm_fakes import FakeQuestionWriter
from test_capture_workbench_pipeline import (
    DeterministicAudioCaptureRuntime,
    EmptyRecordingCaptureRuntime,
)

HEADERS = {"Authorization": f"Bearer {AUTH_TOKEN}"}
JAPANESE = ("窓を閉めてもいいですか。", "はい、お願いします。", "外は寒いですね。")
CHINESE = ("可以關窗嗎？", "好的，麻煩你。", "外面很冷呢。")
Answer = str | Exception | Callable[[], str]


class SpokenRuntime(DeterministicAudioCaptureRuntime):
    """A recording of the given parts, one second each."""

    def __init__(self, *parts: str) -> None:
        super().__init__()
        self._parts = parts

    def start_capture(self, *args: object, **kwargs: object) -> CaptureOperation:
        operation = super().start_capture(*args, **kwargs)
        payload = self.raw.model_dump(mode="json", by_alias=True)
        payload["segments"] = [
            {
                "segmentId": f"time-{index}",
                "order": index,
                "locator": {"kind": "time", "startMs": index * 1000, "endMs": index * 1000 + 900},
                "text": text,
            }
            for index, text in enumerate(self._parts)
        ]
        payload["sourceText"] = "\n".join(self._parts)
        self.raw = RawCapture.model_validate(payload)
        self.result = None
        return operation


class ScriptedTranslator:
    """Gives, for each part it is asked for, the next answer."""

    def __init__(self, *answers: Answer) -> None:
        self.answers = list(answers)
        self.asked: list[str] = []
        self.languages: set[str] = set()
        self.releases = 0

    def translate(self, source_text: str, *, source_language: str) -> str:
        self.asked.append(source_text)
        self.languages.add(source_language)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer if isinstance(answer, str) else answer()

    def in_traditional_characters(self, chinese_text: str) -> str:
        return to_traditional(chinese_text)

    def release_resources(self) -> None:
        self.releases += 1


class Studio:
    """The app with a scripted recording and translator, over its HTTP interface."""

    def __init__(
        self,
        data_dir: Path,
        translator: ScriptedTranslator,
        runtime: DeterministicAudioCaptureRuntime | None = None,
    ) -> None:
        self.runtime = runtime or SpokenRuntime(*JAPANESE)
        self.app = create_app(
            settings=Settings(data_dir=data_dir, api_token=AUTH_TOKEN, llm_provider="fake"),
            llm_provider=FakeQuestionWriter(),
            capture_runtime_client=self.runtime,
            source_processing_async_jobs=False,
            background_question_jobs=False,
        )
        self.app.state.chunk_translator = SourceChunkTranslator(
            self.app.state.database,
            translator=lambda: translator,
            batch_translator=lambda: translator,
        )
        # Not entered: its shutdown would settle what a crash leaves behind.
        self.client = TestClient(self.app, raise_server_exceptions=False)
        self.project_id = ""

    def import_recording(self, language_hint: str = "ja") -> httpx.Response:
        self.project_id = _create_project(self.client, HEADERS)
        return self.client.post(
            f"/projects/{self.project_id}/sources",
            headers=HEADERS | {"X-Cert-Prep-Operation-Id": "import"},
            data={"language_hint": language_hint},
            files={"file": ("talk.mp3", minimal_audio(".mp3"), "audio/mpeg")},
        )

    @property
    def sources_url(self) -> str:
        return f"/projects/{self.project_id}/sources"

    def source(self) -> dict:
        (source,) = self.client.get(self.sources_url, headers=HEADERS).json()["items"]
        return source

    def chunks(self) -> list[dict]:
        url = f"{self.sources_url}/{self.source()['id']}/chunks"
        return self.client.get(url, headers=HEADERS).json()["items"]

    def translations(self) -> list[str | None]:
        return [chunk["translated_text"] for chunk in self.chunks()]

    def statuses(self) -> tuple[str, str, str]:
        source = self.source()
        return source["status"], source["transcription_status"], source["translation_status"]

    def operation(self, operation_id: str = "import") -> dict:
        url = f"/projects/{self.project_id}/source-operations/{operation_id}"
        return self.client.get(url, headers=HEADERS).json()

    def cancel(self) -> None:
        """From inside the import, which runs within its request here."""

        sources = self.app.state.source_repository.sources_of(self.project_id)
        source_library.cancel_processing(
            self.app.state.source_operation_repository,
            self.app.state.source_work,
            self.project_id,
            sources[0].id,
        )


def test_the_transcript_is_stored_before_the_first_translation(tmp_path: Path) -> None:
    seen: dict[str, object] = {}

    def first() -> str:
        sources = studio.app.state.source_repository
        (source,) = sources.sources_of(studio.project_id)
        operation = studio.app.state.source_operation_repository.operation(
            studio.project_id, "import"
        )
        seen["source"] = (source.status, source.transcription_status, source.translation_status)
        seen["with"] = (source.effective_transcription_model, source.transcription_device)
        seen["provenance"] = source.extraction_provenance is not None
        seen["operation"] = (operation.status, operation.phase, operation.cancellable)
        seen["text"] = [chunk.text for chunk in sources.chunks_of(studio.project_id, source.id)]
        return CHINESE[0]

    def second() -> str:
        (source,) = studio.app.state.source_repository.sources_of(studio.project_id)
        chunks = studio.app.state.source_repository.chunks_of(studio.project_id, source.id)
        seen["stored so far"] = [chunk.translated_text for chunk in chunks]
        return CHINESE[1]

    translator = ScriptedTranslator(first, second, CHINESE[2])
    studio = Studio(tmp_path, translator)

    response = studio.import_recording()

    assert response.status_code == 201
    assert seen == {
        "source": ("processing", "succeeded", "pending"),
        "with": ("tea-asr-1.1-mini", "cpu"),
        "provenance": True,
        "operation": ("running", "translating", True),
        "text": list(JAPANESE),
        "stored so far": [CHINESE[0], None, None],
    }
    assert response.json()["status"] == "ready"
    assert studio.statuses() == ("ready", "succeeded", "succeeded")
    assert studio.source()["duration_ms"] == 2900
    assert studio.translations() == list(CHINESE)
    assert studio.operation()["status"] == "succeeded"
    assert (translator.languages, translator.releases) == ({"ja"}, 1)


@pytest.mark.parametrize("answers", [0, 1])
def test_without_a_model_the_recording_is_imported_and_nothing_more_is_asked(
    tmp_path: Path, answers: int
) -> None:
    translator = ScriptedTranslator(
        *CHINESE[:answers], LanguageModelUnavailable("Ollama unavailable")
    )
    studio = Studio(tmp_path, translator)

    response = studio.import_recording()

    assert response.status_code == 201
    assert len(translator.asked) == answers + 1
    assert studio.statuses() == ("ready", "succeeded", "failed")
    assert [chunk["text"] for chunk in studio.chunks()] == list(JAPANESE)
    assert studio.translations() == [*CHINESE[:answers], *[None] * (3 - answers)]
    assert studio.operation()["status"] == "succeeded"


@pytest.mark.parametrize(
    "answer",
    [
        httpx.ReadTimeout("too slow"),
        RuntimeError("token repeat limit"),
        "",
        JAPANESE[1],
        "はい、おねがいします",
    ],
    ids=["time-out", "error", "empty", "the same", "Japanese"],
)
def test_one_part_without_a_translation_does_not_stop_the_next(
    tmp_path: Path, answer: str | Exception
) -> None:
    studio = Studio(tmp_path, ScriptedTranslator(CHINESE[0], answer, CHINESE[2]))

    assert studio.import_recording().status_code == 201

    assert studio.statuses() == ("ready", "succeeded", "failed")
    assert studio.translations() == [CHINESE[0], None, CHINESE[2]]
    assert [chunk["translation_stale"] for chunk in studio.chunks()] == [False, True, False]


def test_a_model_that_leaves_one_part_after_the_other_unanswered_is_not_asked_for_all(
    tmp_path: Path,
) -> None:
    slow = [httpx.ReadTimeout("too slow")] * 9
    translator = ScriptedTranslator(*slow[:2], CHINESE[0], *slow)
    studio = Studio(tmp_path, translator, SpokenRuntime(*JAPANESE * 4))

    assert studio.import_recording().status_code == 201

    assert len(translator.asked) == 6
    assert studio.statuses() == ("ready", "succeeded", "failed")
    assert translator.releases == 1


def test_canceling_while_it_translates_keeps_the_text_and_what_was_translated(
    tmp_path: Path,
) -> None:
    def cancel() -> str:
        studio.cancel()
        return CHINESE[1]

    translator = ScriptedTranslator(CHINESE[0], cancel)
    studio = Studio(tmp_path, translator)

    assert studio.import_recording().json()["status"] == "canceled"

    assert studio.statuses() == ("canceled", "succeeded", "canceled")
    assert [chunk["text"] for chunk in studio.chunks()] == list(JAPANESE)
    assert studio.translations() == [CHINESE[0], None, None]
    (source,) = studio.app.state.source_repository.sources_of(studio.project_id)
    assert source.extraction_provenance is not None
    assert studio.operation()["status"] == "canceled"
    assert (len(translator.asked), translator.releases) == (2, 1)


def test_a_retry_after_that_goes_on_where_it_was_canceled(tmp_path: Path) -> None:
    def cancel() -> str:
        studio.cancel()
        return CHINESE[1]

    translator = ScriptedTranslator(CHINESE[0], cancel, *CHINESE[1:])
    studio = Studio(tmp_path, translator)
    studio.import_recording()
    before = studio.chunks()

    retried = studio.client.post(
        f"{studio.sources_url}/{studio.source()['id']}/retry",
        headers=HEADERS | {"X-Cert-Prep-Operation-Id": "retry"},
    )

    assert retried.status_code == 202
    assert studio.operation("retry")["status"] == "succeeded"
    assert studio.statuses() == ("ready", "succeeded", "succeeded")
    assert studio.translations() == list(CHINESE)
    assert [chunk["id"] for chunk in studio.chunks()] == [chunk["id"] for chunk in before]
    assert translator.asked == [JAPANESE[0], JAPANESE[1], JAPANESE[1], JAPANESE[2]]
    assert len(studio.runtime.created_request_ids) == 1


def test_questions_can_be_asked_of_a_canceled_recording(tmp_path: Path) -> None:
    def cancel() -> str:
        studio.cancel()
        return CHINESE[0]

    studio = Studio(tmp_path, ScriptedTranslator(cancel))
    studio.import_recording()
    written = studio.client.post(
        f"{studio.sources_url}/{studio.source()['id']}/questions",
        headers=HEADERS,
        json={"limit": 2},
    )

    assert written.status_code == 201, written.text
    assert studio.source()["status"] == "ready"


def test_after_a_restart_while_it_translated_the_recording_can_be_used(tmp_path: Path) -> None:
    class Killed(BaseException):
        """The process is gone: nothing of the run can settle it."""

    def die() -> str:
        raise Killed

    studio = Studio(tmp_path, ScriptedTranslator(CHINESE[0], die))
    studio.import_recording()
    assert (studio.statuses(), studio.operation()["phase"]) == (
        ("processing", "succeeded", "pending"),
        "translating",
    )

    restarted = Studio(tmp_path, ScriptedTranslator(*CHINESE[1:]))
    restarted.project_id = studio.project_id

    assert restarted.statuses() == ("ready", "succeeded", "failed")
    assert restarted.source()["failure_message"] is None
    assert [chunk["text"] for chunk in restarted.chunks()] == list(JAPANESE)
    assert restarted.translations() == [CHINESE[0], None, None]
    assert restarted.operation()["status"] == "failed"

    # "Translate unfinished segments" does the rest.
    restarted.client.post(
        f"{restarted.sources_url}/{restarted.source()['id']}/translations", headers=HEADERS
    )
    assert restarted.translations() == list(CHINESE)
    assert restarted.statuses() == ("ready", "succeeded", "succeeded")


def test_a_defect_while_it_translates_leaves_the_transcript_too(tmp_path: Path, monkeypatch) -> None:
    studio = Studio(tmp_path, ScriptedTranslator(*CHINESE))

    def locked(*_args: object, **_kwargs: object) -> bool:
        raise OperationalError("database is locked")

    monkeypatch.setattr(SourceChunkTranslator, "_store", locked)

    assert studio.import_recording().status_code == 500

    assert studio.statuses() == ("ready", "succeeded", "failed")
    assert [chunk["text"] for chunk in studio.chunks()] == list(JAPANESE)


def test_a_recording_in_chinese_needs_no_model(tmp_path: Path) -> None:
    translator = ScriptedTranslator()
    studio = Studio(
        tmp_path,
        translator,
        # The second part quotes Japanese; the recording as a whole says that it is Chinese.
        SpokenRuntime("这里有学校和图书馆，请大家安静一点。", "日语说「すみません」。"),
    )

    assert studio.import_recording("zh-Hans").status_code == 201

    assert translator.asked == []
    assert studio.statuses() == ("ready", "succeeded", "succeeded")
    texts = [chunk["text"] for chunk in studio.chunks()]
    assert texts == ["这里有学校和图书馆，请大家安静一点。", "日语说「すみません」。"]
    assert studio.translations() == [to_traditional(text) for text in texts]
    assert studio.translations()[0] == "這裡有學校和圖書館，請大家安靜一點。"


def test_a_recording_without_speech_completes_without_a_model(tmp_path: Path) -> None:
    translator = ScriptedTranslator()
    studio = Studio(tmp_path, translator, EmptyRecordingCaptureRuntime())

    assert studio.import_recording().status_code == 201

    assert studio.statuses() == ("no_text_detected", "succeeded", "succeeded")
    assert studio.chunks() == translator.asked == []
    assert studio.operation()["status"] == "succeeded"


def test_the_button_of_one_part_says_when_it_did_not_work(tmp_path: Path) -> None:
    studio = Studio(
        tmp_path,
        ScriptedTranslator(
            CHINESE[0], "", CHINESE[2], JAPANESE[1], LanguageModelUnavailable("gone"), CHINESE[1]
        ),
    )
    studio.import_recording()
    second = studio.chunks()[1]["id"]
    url = f"{studio.sources_url}/{studio.source()['id']}/chunks/{second}/translation"

    japanese, gone, done = (studio.client.post(url, headers=HEADERS) for _ in range(3))

    assert (japanese.status_code, japanese.json()["code"]) == (502, "translation_unusable")
    assert (gone.status_code, gone.json()["code"]) == (503, "translation_provider_unavailable")
    assert (done.status_code, done.json()["translated_text"]) == (200, CHINESE[1])
    assert studio.statuses() == ("ready", "succeeded", "succeeded")


def test_translate_unfinished_segments_goes_on_after_a_part_that_stays_japanese(
    tmp_path: Path,
) -> None:
    studio = Studio(
        tmp_path,
        ScriptedTranslator(
            LanguageModelUnavailable("gone"), JAPANESE[0], TimeoutError(), CHINESE[2]
        ),
    )
    studio.import_recording()

    answered = studio.client.post(
        f"{studio.sources_url}/{studio.source()['id']}/translations", headers=HEADERS
    )

    assert answered.status_code == 200
    assert [item["translated_text"] for item in answered.json()["items"]] == [CHINESE[2]]
    assert studio.translations() == [None, None, CHINESE[2]]
    assert studio.statuses() == ("ready", "succeeded", "failed")


def test_a_part_corrected_while_it_translates_is_translated_as_corrected(tmp_path: Path) -> None:
    corrected = "外は暑いですね。"

    def correct_the_first_and_the_last() -> str:
        sources = studio.app.state.source_repository
        (source,) = sources.sources_of(studio.project_id)
        chunks = sources.chunks_of(studio.project_id, source.id)
        for chunk in (chunks[0], chunks[2]):
            sources.edit_chunk_text(studio.project_id, source.id, chunk.id, corrected)
        return CHINESE[0]

    translator = ScriptedTranslator(correct_the_first_and_the_last, CHINESE[1], "外面很熱呢。")
    studio = Studio(tmp_path, translator)

    studio.import_recording()

    # The answer for the first belongs to its old text.
    assert studio.translations() == [None, CHINESE[1], "外面很熱呢。"]
    assert translator.asked == [JAPANESE[0], JAPANESE[1], corrected]
    assert studio.statuses() == ("ready", "succeeded", "failed")
