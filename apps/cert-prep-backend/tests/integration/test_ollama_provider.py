from dataclasses import replace
import json
import logging
from io import BytesIO
from pathlib import Path
import threading
import time

import pytest

from cert_prep_backend.bootstrap.app import create_app
from cert_prep_backend.platform.errors import LanguageModelUnavailable
from cert_prep_backend.platform.config import Settings
from cert_prep_backend.ai_providers.infrastructure import machine_inventory as machine_inventory_module
from cert_prep_backend.ai_providers.infrastructure import ollama_transport
from cert_prep_backend.authoring.domain.models import QuestionSuggestion, SourceChunk
from cert_prep_backend.authoring.infrastructure.ollama_question_writer import OllamaQuestionWriter
from cert_prep_backend.authoring.infrastructure.response_parsing import (
    RATIONALE_LANGUAGE_INSTRUCTION,
)
from cert_prep_backend.ai_providers.infrastructure.ollama_transport import OllamaProvider
from cert_prep_contracts.hardware import (
    MachineAcceleratorSnapshot,
    MachineCpuSnapshot,
    MachineInventorySnapshot,
    MachineRamSnapshot,
    MachineStorageSnapshot,
)
from cert_prep_contracts.llm import LLMExecutionMode, LLMExecutionPolicy
from cert_prep_ollama.profiles import DEFAULT_PROFILE_ID, select_ollama_profile
from cert_prep_ollama.server_coordinator import OllamaServerCoordinator
from fastapi.testclient import TestClient
from llm_test_fakes import (
    FailingListOllamaClient,
    FlakyListOllamaClient,
    GIB,
    RecordingOllamaClient,
    _profile_inventory,
)


AUTH_HEADERS = {"Authorization": "Bearer test-token"}
_CUDA_FIXTURE = (
    Path(__file__).resolve().parents[4]
    / "packages/cert-prep-ollama/tests/fixtures/ollama_0_40_13/cuda-dgpu-hip-hidden.log"
)


def _rtx_4060_inventory() -> MachineInventorySnapshot:
    radeon = MachineAcceleratorSnapshot(
        kind="gpu",
        name="AMD Radeon(TM) 880M Graphics",
        classification="integrated",
        pci_vendor_id="1002",
        pci_device_id="150e",
    )
    rtx = MachineAcceleratorSnapshot(
        kind="gpu",
        name="NVIDIA GeForce RTX 4060 Laptop GPU",
        classification="dedicated",
        pci_vendor_id="10de",
        pci_device_id="28a0",
        device_id="GPU-3c990263-ad20-7ce7-1ad5-cae44a0d9df3",
    )
    return MachineInventorySnapshot(
        platform="Windows",
        platform_version="10.0.26100",
        architecture="AMD64",
        cpu=MachineCpuSnapshot(architecture="AMD64"),
        ram=MachineRamSnapshot(32 * 1024**3, 16 * 1024**3),
        storage=MachineStorageSnapshot("C:\\", 64 * 1024**3, 128 * 1024**3),
        accelerators=(radeon, rtx),
    )


class _LogStdout:
    def __init__(self, data: bytes) -> None:
        self._bio = BytesIO(data)
        self.drained = threading.Event()
        if not data:
            self.drained.set()

    def readline(self, size: int = -1) -> bytes:
        chunk = self._bio.readline(size)
        if not chunk:
            self.drained.set()
        return chunk


class _OwnedServerProcess:
    def __init__(self, pid: int, stdout_data: bytes) -> None:
        self.pid = pid
        self._returncode: int | None = None
        self.stdout = _LogStdout(stdout_data)

    def poll(self) -> int | None:
        return self._returncode

    def terminate(self) -> None:
        self._returncode = 0

    def kill(self) -> None:
        self.terminate()

    def wait_drained(self, timeout: float = 2.0) -> bool:
        return self.stdout.drained.wait(timeout=timeout)


class _OwnedServerFleet:
    """One fake owned server whose stdout is a log fixture."""

    def __init__(self, log: str) -> None:
        self._log = log
        self.procs: list[_OwnedServerProcess] = []

    def spawn(self, *_args, **_kwargs) -> _OwnedServerProcess:
        proc = _OwnedServerProcess(
            pid=5000 + len(self.procs),
            stdout_data=self._log.encode("utf-8"),
        )
        self.procs.append(proc)
        return proc

    def terminate(self, pid: int) -> None:
        for proc in self.procs:
            if proc.pid == pid:
                proc.terminate()

    def probe(self, _host: str) -> bool:
        return any(proc.poll() is None for proc in self.procs)

    def coordinator(self) -> OllamaServerCoordinator:
        return OllamaServerCoordinator(
            host="http://127.0.0.1:11434",
            inventory_provider=_rtx_4060_inventory,
            executable_resolver=lambda: Path("ollama"),
            process_factory=self.spawn,
            api_probe=self.probe,
            tree_terminator=self.terminate,
        )


def _cpu_execution_policy() -> LLMExecutionPolicy:
    return LLMExecutionPolicy(
        mode=LLMExecutionMode.CPU,
        warning="Acceleration was not confirmed; using CPU.",
    )


class SequencedOllamaClient(RecordingOllamaClient):
    def __init__(self, *, models: list[str], chat_contents: list[str | Exception]) -> None:
        super().__init__(models=models)
        self._chat_contents = list(chat_contents)

    def chat(self, **kwargs) -> dict:
        if not self._chat_contents:
            raise AssertionError("unexpected additional Ollama chat call")
        next_content = self._chat_contents.pop(0)
        if isinstance(next_content, Exception):
            self.chat_calls.append(kwargs)
            raise next_content
        self.chat_content = next_content
        return super().chat(**kwargs)


def _reasoning_chunks() -> list[SourceChunk]:
    return [
        SourceChunk(
            id="chunk-1",
            page_number=2,
            text="Question 1 Choose the correct word. A alpha B beta.",
            source_excerpt="Question 1 Choose the correct word.",
        ),
        SourceChunk(
            id="chunk-2",
            page_number=3,
            text="Question 2 Choose the correct word. A gamma B delta.",
            source_excerpt="Question 2 Choose the correct word.",
        ),
    ]


def _reasoning_item(chunk: SourceChunk, number: int) -> dict:
    first, second = (("alpha", "beta") if number == 1 else ("gamma", "delta"))
    question = f"Question {number} Choose the correct word."
    return {
        "chunk_id": chunk.id,
        "citation_page": chunk.page_number,
        "question": question,
        "choices": [f"A {first}", f"B {second}"],
        "answer": "A",
        "answer_key_source": "ai_inferred",
        "rationale": f"The visible source supports {first}.",
        "source_excerpt": question,
        "confidence": 0.9,
        "source_question_number": str(number),
    }


def test_ollama_health_does_not_use_installed_non_primary_model(monkeypatch) -> None:
    fake_client = RecordingOllamaClient(models=["other-model"])
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
    )
    provider._client = fake_client

    health = provider.health()

    assert health.available is False
    assert health.model == "qwen3.5:4b"
    assert health.configured_model == "qwen3.5:4b"
    assert health.effective_model is None
    assert health.fallback_models == ()
    assert health.fallback_reason is None
    assert health.unavailable_reason == "model_missing"
    assert fake_client.chat_calls == []
    assert fake_client.pull_calls == 0

def test_ollama_health_includes_profile_selection_fields(monkeypatch) -> None:
    selection = select_ollama_profile(
        _profile_inventory(total_ram=16 * GIB, free_disk=64 * GIB),
        profile_id=DEFAULT_PROFILE_ID,
    )
    fake_client = RecordingOllamaClient(models=[selection.selected_profile.local_model])
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model=selection.selected_profile.local_model,
        timeout_seconds=1,
        profile_selection=selection,
    )
    provider._client = fake_client

    health = provider.health()

    assert health.available is True
    assert health.profile_id == DEFAULT_PROFILE_ID
    assert health.base_model == "qwen3.5:4b"
    assert health.modelfile_sha256 == selection.modelfile_sha256
    assert health.profile_reason == selection.reason
    assert health.profile_warnings == selection.warnings
    assert health.effective_model == selection.selected_profile.local_model
    assert fake_client.pull_calls == 0


def test_ollama_cpu_policy_logs_once_and_health_reports_execution_metadata(
    caplog,
) -> None:
    fake_client = RecordingOllamaClient(models=["qwen3.5:4b"])

    with caplog.at_level(logging.WARNING, logger=ollama_transport.__name__):
        provider = OllamaProvider(
            host="http://127.0.0.1:11434",
            model="qwen3.5:4b",
            timeout_seconds=1,
            execution_policy=_cpu_execution_policy(),
            client=fake_client,
        )
        first = provider.health()
        second = provider.health()

    records = [
        record for record in caplog.records if record.name == ollama_transport.__name__
    ]
    assert first.execution_mode == LLMExecutionMode.CPU
    assert first.execution_warning == "Acceleration was not confirmed; using CPU."
    assert first.fallback_reason is None
    assert second.execution_mode == LLMExecutionMode.CPU
    assert len(records) == 1
    assert "Ollama CPU fallback" in records[0].message


def test_ollama_unavailable_health_preserves_cpu_execution_metadata() -> None:
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        execution_policy=_cpu_execution_policy(),
        client=RecordingOllamaClient(models=[]),
    )

    health = provider.health()

    assert health.available is False
    assert health.execution_mode == LLMExecutionMode.CPU
    assert health.execution_warning is not None
    assert health.fallback_reason is None


def test_llm_health_api_serializes_cpu_execution_metadata(tmp_path) -> None:
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        execution_policy=_cpu_execution_policy(),
        client=RecordingOllamaClient(models=["qwen3.5:4b"]),
    )
    client = TestClient(
        create_app(
            settings=Settings(data_dir=tmp_path, api_token="test-token"),
            llm_provider=provider,
        )
    )

    response = client.get("/llm/health", headers=AUTH_HEADERS)

    assert response.status_code == 200
    assert response.json()["execution_mode"] == "cpu"
    assert response.json()["execution_warning"] == (
        "Acceleration was not confirmed; using CPU."
    )
    assert response.json()["fallback_reason"] is None


def test_ollama_health_accepts_implicit_latest_profile_alias(monkeypatch) -> None:
    model = "cert-prep-qwen3.5-4b-study-8k"
    fake_client = RecordingOllamaClient(models=[f"{model}:latest"])
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model=model,
        timeout_seconds=1,
    )
    provider._client = fake_client

    health = provider.health()

    assert health.available is True
    assert health.configured_model == model
    assert health.effective_model == model
    assert health.unavailable_reason is None
    assert fake_client.pull_calls == 0


def test_ollama_reasoning_requests_exact_distinct_count_when_source_supports_it() -> None:
    chunks = _reasoning_chunks()
    fake_client = RecordingOllamaClient(
        models=["qwen3.5:4b"],
        chat_content=json.dumps(
            {"items": [_reasoning_item(chunks[0], 1), _reasoning_item(chunks[1], 2)]}
        ),
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    suggestions = OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=2).suggestions

    assert [suggestion.source_question_number for suggestion in suggestions] == ["1", "2"]
    assert len(fake_client.chat_calls) == 1
    prompt = fake_client.chat_calls[0]["messages"][1]["content"]
    system_prompt = fake_client.chat_calls[0]["messages"][0]["content"]
    assert fake_client.chat_calls[0]["format"] == "json"
    assert system_prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert "If at least 2 valid items are present, return exactly 2" in prompt
    assert "If fewer valid items are present, return only those items" in prompt
    assert "Never invent, duplicate, or split an item" in prompt


def test_ollama_reasoning_retries_invalid_json_once_without_switching_provider() -> None:
    chunks = _reasoning_chunks()
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=["not-json", json.dumps({"items": [_reasoning_item(chunks[0], 1)]})],
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    suggestions = OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=1).suggestions

    assert len(suggestions) == 1
    assert [call["model"] for call in fake_client.chat_calls] == ["qwen3.5:4b", "qwen3.5:4b"]
    assert all(call["format"] == "json" for call in fake_client.chat_calls)


def test_ollama_reasoning_forces_num_gpu_zero_in_cpu_mode() -> None:
    chunks = _reasoning_chunks()
    fake_client = RecordingOllamaClient(
        models=["qwen3.5:4b"],
        chat_content=json.dumps(
            {"items": [_reasoning_item(chunks[0], 1), _reasoning_item(chunks[1], 2)]}
        ),
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        execution_policy=_cpu_execution_policy(),
        client=fake_client,
    )

    OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=2)

    assert fake_client.chat_calls[0]["options"]["num_gpu"] == 0


def test_ollama_reasoning_uses_one_supplemental_pass_for_a_short_grounded_result() -> None:
    chunks = _reasoning_chunks()
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=[
            json.dumps({"items": [_reasoning_item(chunks[0], 1)]}),
            json.dumps({"items": [_reasoning_item(chunks[1], 2)]}),
        ],
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    suggestions = OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=2).suggestions

    assert [suggestion.source_question_number for suggestion in suggestions] == ["1", "2"]
    assert len(fake_client.chat_calls) == 2
    assert fake_client.chat_calls[0]["model"] == fake_client.chat_calls[1]["model"]
    assert fake_client.chat_calls[0]["options"] == fake_client.chat_calls[1]["options"]
    assert fake_client.chat_calls[0]["keep_alive"] == fake_client.chat_calls[1]["keep_alive"]
    supplemental_prompt = fake_client.chat_calls[1]["messages"][1]["content"]
    assert supplemental_prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert "single supplemental pass" in supplemental_prompt
    assert "chunk_id=chunk-1" in supplemental_prompt
    assert "[[chunk_id:chunk-2 page:3]]" in supplemental_prompt


def test_ollama_reasoning_supplements_a_malformed_initial_item_once() -> None:
    first, second = _reasoning_chunks()
    chunks = [
        first,
        # The first prompt has no room for the page after this one.
        replace(second, text=second.text + " filler" * 400),
        SourceChunk(
            id="chunk-3",
            page_number=4,
            text="Question 3 Choose the correct word. A gamma B delta.",
            source_excerpt="Question 3 Choose the correct word.",
        ),
    ]
    malformed = {
        **_reasoning_item(chunks[0], 1),
        "choices": ["alpha"],
        "answer": "alpha",
    }
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=[
            json.dumps({"items": [malformed]}),
            json.dumps(
                {"items": [_reasoning_item(chunks[2], 3), _reasoning_item(chunks[0], 1)]}
            ),
        ],
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    suggestions = OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=2).suggestions

    assert [suggestion.source_question_number for suggestion in suggestions] == ["3", "1"]
    assert len(fake_client.chat_calls) == 2
    supplemental_prompt = fake_client.chat_calls[1]["messages"][1]["content"]
    assert supplemental_prompt.endswith(RATIONALE_LANGUAGE_INSTRUCTION)
    assert "No item from the prior response passed strict validation" in supplemental_prompt
    assert supplemental_prompt.index("[[chunk_id:chunk-3") < supplemental_prompt.index(
        "[[chunk_id:chunk-1"
    )


def test_ollama_reasoning_stops_after_one_empty_supplemental_pass() -> None:
    chunks = _reasoning_chunks()
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=[
            json.dumps({"items": [_reasoning_item(chunks[0], 1)]}),
            json.dumps({"items": []}),
        ],
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    suggestions = OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=2).suggestions

    assert [suggestion.source_question_number for suggestion in suggestions] == ["1"]
    assert len(fake_client.chat_calls) == 2


def test_ollama_reasoning_discards_a_supplemental_duplicate_before_filling() -> None:
    chunks = _reasoning_chunks()
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=[
            json.dumps({"items": [_reasoning_item(chunks[0], 1)]}),
            json.dumps(
                {"items": [_reasoning_item(chunks[0], 1), _reasoning_item(chunks[1], 2)]}
            ),
        ],
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    suggestions = OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=2).suggestions

    assert [suggestion.source_question_number for suggestion in suggestions] == ["1", "2"]
    assert len(fake_client.chat_calls) == 2


def test_ollama_reasoning_does_not_supplement_a_single_item_background_request() -> None:
    chunks = _reasoning_chunks()
    malformed = {
        **_reasoning_item(chunks[0], 1),
        "choices": ["alpha"],
        "answer": "alpha",
    }
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=[json.dumps({"items": [malformed]})],
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    assert OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=1).suggestions == []
    assert len(fake_client.chat_calls) == 1


def test_ollama_reasoning_does_not_supplement_notice_only_source() -> None:
    notice = SourceChunk(
        id="notice",
        page_number=1,
        text="JLPT N1 test booklet title and version notice.",
        source_excerpt="JLPT N1 test booklet title and version notice.",
    )
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=[json.dumps({"items": []})],
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    assert OllamaQuestionWriter(provider).write_reasoning_questions([notice], limit=2).suggestions == []
    assert len(fake_client.chat_calls) == 1


def test_ollama_reasoning_supplements_a_valid_source_classifier_false_negative() -> None:
    chunks = [
        SourceChunk(
            id="chunk-1",
            page_number=2,
            text="Question 1. 1 foo 2 bar",
            source_excerpt="Question 1.",
        ),
        SourceChunk(
            id="chunk-2",
            page_number=3,
            text="Question 2. 1 baz 2 qux",
            source_excerpt="Question 2.",
        ),
    ]
    first = {
        "chunk_id": "chunk-1",
        "citation_page": 2,
        "question": "Question 1.",
        "choices": ["1 foo", "2 bar"],
        "answer": "1",
        "answer_key_source": "ai_inferred",
        "rationale": "The visible source supports foo.",
        "source_excerpt": "Question 1.",
        "confidence": 0.9,
        "source_question_number": "1",
    }
    second = {
        "chunk_id": "chunk-2",
        "citation_page": 3,
        "question": "Question 2.",
        "choices": ["1 baz", "2 qux"],
        "answer": "2",
        "answer_key_source": "ai_inferred",
        "rationale": "The visible source supports qux.",
        "source_excerpt": "Question 2.",
        "confidence": 0.9,
        "source_question_number": "2",
    }
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=[
            json.dumps({"items": [first]}),
            json.dumps({"items": [second]}),
        ],
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    suggestions = OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=2).suggestions

    assert [suggestion.source_question_number for suggestion in suggestions] == ["1", "2"]
    assert len(fake_client.chat_calls) == 2


def test_ollama_reasoning_runtime_failure_does_not_try_another_model() -> None:
    chunks = _reasoning_chunks()
    primary_item = {**_reasoning_item(chunks[0], 1), "rationale": "primary partial"}
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b", "other-model"],
        chat_contents=[
            json.dumps({"items": [primary_item]}),
            RuntimeError("primary model runner crashed"),
        ],
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=fake_client,
    )

    with pytest.raises(LanguageModelUnavailable, match="primary model runner crashed"):
        OllamaQuestionWriter(provider).write_reasoning_questions(chunks, limit=2)

    assert [call["model"] for call in fake_client.chat_calls] == [
        "qwen3.5:4b",
        "qwen3.5:4b",
    ]
    attribution = provider.generation_attribution()
    assert attribution.effective_model is None
    assert attribution.fallback_reason is None

def test_ollama_profile_apis_return_200(monkeypatch, tmp_path) -> None:
    inventory = _profile_inventory(total_ram=16 * GIB, free_disk=64 * GIB)
    monkeypatch.setattr(
        machine_inventory_module,
        "collect_machine_inventory",
        lambda **_kwargs: inventory,
    )
    client = TestClient(
        create_app(
            settings=Settings(
                data_dir=tmp_path,
                api_token="test-token",
                llm_provider="ollama",
            ),
            llm_installation_async_jobs=False,
        )
    )

    profiles_response = client.get("/llm/profiles", headers=AUTH_HEADERS)
    selection_response = client.get("/llm/profile-selection", headers=AUTH_HEADERS)
    inventory_response = client.get("/llm/machine-inventory", headers=AUTH_HEADERS)

    assert profiles_response.status_code == 200
    assert any(
        item["profile_id"] == DEFAULT_PROFILE_ID for item in profiles_response.json()["items"]
    )
    assert selection_response.status_code == 200
    assert selection_response.json()["profile_id"] == DEFAULT_PROFILE_ID
    assert selection_response.json()["effective_model"] == "cert-prep-qwen3.5-4b-study-8k"
    assert inventory_response.status_code == 200
    assert inventory_response.json()["ram"]["total_bytes"] == 16 * GIB

def test_ollama_profile_selection_api_reports_disabled_fixed_raw_model(tmp_path) -> None:
    client = TestClient(
        create_app(
            settings=Settings(
                data_dir=tmp_path,
                api_token="test-token",
                llm_provider="ollama",
                ollama_profile_enabled=False,
            ),
            llm_installation_async_jobs=False,
        )
    )

    response = client.get("/llm/profile-selection", headers=AUTH_HEADERS)

    assert response.status_code == 200
    assert response.json()["profile_enabled"] is False
    assert response.json()["effective_model"] == "qwen3.5:4b"
    assert response.json()["fallback_models"] == []

def test_ollama_machine_inventory_is_cached_and_refreshable(monkeypatch, tmp_path) -> None:
    inventories = [
        _profile_inventory(total_ram=16 * GIB, free_disk=64 * GIB),
        _profile_inventory(total_ram=12 * GIB, free_disk=32 * GIB),
    ]
    calls: list[object] = []

    def fake_collect_machine_inventory(**_kwargs):
        calls.append(object())
        return inventories[min(len(calls) - 1, len(inventories) - 1)]

    monkeypatch.setattr(
        machine_inventory_module,
        "collect_machine_inventory",
        fake_collect_machine_inventory,
    )
    settings = Settings(data_dir=tmp_path, llm_provider="ollama")

    first = machine_inventory_module.collect_ollama_machine_inventory(settings)
    second = machine_inventory_module.collect_ollama_machine_inventory(settings)
    refreshed = machine_inventory_module.collect_ollama_machine_inventory(
        settings,
        refresh=True,
    )

    assert first is second
    assert refreshed is inventories[1]
    assert len(calls) == 2

def test_ollama_profile_inventory_is_deferred_until_used(monkeypatch, tmp_path) -> None:
    calls: list[object] = []
    inventory = _profile_inventory(total_ram=16 * GIB, free_disk=64 * GIB)

    def fake_collect_machine_inventory(**_kwargs):
        calls.append(object())
        return inventory

    monkeypatch.setattr(
        machine_inventory_module,
        "collect_machine_inventory",
        fake_collect_machine_inventory,
    )

    client = TestClient(
        create_app(
            settings=Settings(
                data_dir=tmp_path,
                api_token="test-token",
                llm_provider="ollama",
            ),
            llm_installation_async_jobs=False,
        )
    )

    assert calls == []
    assert client.get("/health").status_code == 200
    assert calls == []

    response = client.get("/llm/profile-selection", headers=AUTH_HEADERS)

    assert response.status_code == 200
    assert response.json()["profile_id"] == DEFAULT_PROFILE_ID
    assert len(calls) == 1

def test_ollama_health_uses_http_api_when_cli_is_not_on_path(monkeypatch) -> None:
    fake_client = RecordingOllamaClient(models=["qwen3.5:4b"])
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: None)
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
    )
    provider._client = fake_client

    health = provider.health()

    assert health.available is True
    assert health.effective_model == "qwen3.5:4b"
    assert health.fallback_reason is None
    assert fake_client.pull_calls == 0

def test_ollama_health_starts_installed_idle_server(monkeypatch) -> None:
    fake_client = FlakyListOllamaClient(models=["qwen3.5:4b"])
    start_calls: list[tuple[str, Path | None]] = []
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    monkeypatch.setattr(
        ollama_transport,
        "ensure_ollama_server_running",
        lambda host, *, executable=None: start_calls.append((host, executable)) or True,
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
    )
    provider._client = fake_client

    health = provider.health()

    assert health.available is True
    assert health.effective_model == "qwen3.5:4b"
    assert start_calls == [("http://127.0.0.1:11434", Path("ollama"))]
    assert fake_client.list_calls == 2
    assert fake_client.pull_calls == 0

def test_ollama_health_reports_not_running_when_idle_server_start_fails(
    monkeypatch,
) -> None:
    fake_client = FailingListOllamaClient()
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    monkeypatch.setattr(
        ollama_transport,
        "ensure_ollama_server_running",
        lambda _host, *, executable=None: False,
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
    )
    provider._client = fake_client

    health = provider.health()

    assert health.available is False
    assert health.unavailable_reason == "ollama_not_running"
    assert "Ollama unavailable" in health.detail
    assert fake_client.pull_calls == 0

def test_llm_health_reports_the_device_an_owned_server_verified(tmp_path: Path) -> None:
    fleet = _OwnedServerFleet(_CUDA_FIXTURE.read_text(encoding="utf-8"))
    coordinator = fleet.coordinator()
    try:
        assert coordinator.ensure_running() is True
        assert fleet.procs[0].wait_drained() is True
        deadline = time.monotonic() + 2.0
        state = ""
        while time.monotonic() < deadline:
            state = coordinator.after_model_load().state
            if state == "verified":
                break
            time.sleep(0.05)
        assert state == "verified"
        provider = OllamaProvider(
            host="http://127.0.0.1:11434",
            model="qwen3.5:4b",
            timeout_seconds=1,
            client=RecordingOllamaClient(models=["qwen3.5:4b"]),
            server=coordinator,
        )
        client = TestClient(
            create_app(
                settings=Settings(data_dir=tmp_path, api_token="test-token"),
                llm_provider=provider,
            )
        )
        response = client.get("/llm/health", headers=AUTH_HEADERS)
        assert response.status_code == 200
        body = response.json()
        device = body["device"]
        policy = coordinator.policy
    finally:
        coordinator.close()

    assert body["detail"] == "model available"
    assert body["execution_mode"] == "auto"
    assert set(device) == {
        "server",
        "requested",
        "verification",
        "observed",
        "corrective_restarts",
    }
    assert device["server"] == "owned"
    assert device["verification"] == "verified"
    assert device["corrective_restarts"] == 0
    assert policy is not None
    assert device["requested"] == {
        "target": policy.target,
        "backend": policy.backend,
        "adapter_name": policy.adapter_name,
    }
    assert device["requested"]["backend"] == "cuda"
    assert device["observed"] == {
        "backend": "cuda",
        "adapter_name": "NVIDIA GeForce RTX 4060 Laptop GPU",
        "offloaded_layers": 34,
        "total_layers": 34,
    }

def test_llm_health_reports_an_external_server_that_was_already_running(
    tmp_path: Path,
) -> None:
    spawned: list[int] = []

    def factory(*_args, **_kwargs) -> object:
        spawned.append(1)
        raise AssertionError("an answering server must not be started by health")

    coordinator = OllamaServerCoordinator(
        host="http://127.0.0.1:11434",
        inventory_provider=_rtx_4060_inventory,
        executable_resolver=lambda: Path("ollama"),
        process_factory=factory,
        api_probe=lambda _host: True,
        tree_terminator=lambda _pid: None,
    )
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        client=RecordingOllamaClient(models=["qwen3.5:4b"]),
        server=coordinator,
    )
    client = TestClient(
        create_app(
            settings=Settings(data_dir=tmp_path, api_token="test-token"),
            llm_provider=provider,
        )
    )

    response = client.get("/llm/health", headers=AUTH_HEADERS)

    assert response.status_code == 200
    assert spawned == []
    assert coordinator.ownership == "external"
    device = response.json()["device"]
    assert device["server"] == "external"
    assert device["requested"] is None
    assert device["verification"] == "not_observable"
    assert device["observed"] is None
    assert device["corrective_restarts"] == 0

def test_llm_health_has_no_device_for_the_fake_provider(tmp_path: Path) -> None:
    client = TestClient(
        create_app(
            settings=Settings(
                data_dir=tmp_path,
                api_token="test-token",
                llm_provider="fake",
            )
        )
    )

    response = client.get("/llm/health", headers=AUTH_HEADERS)

    assert response.status_code == 200
    assert response.json()["provider"] == "fake"
    assert response.json()["device"] is None

def test_ollama_fast_first_question_maps_compact_json_to_candidate_choice(
    monkeypatch,
) -> None:
    fake_client = RecordingOllamaClient(
        models=["qwen3.5:4b"],
        chat_content=(
            '{"target":"窓辺","reading":"まどべ","answer":"2",'
            '"rationale":"Qwen picked the closest reading.","confidence":"high"}'
        ),
    )
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
    )
    provider._client = fake_client
    chunk = SourceChunk(
        id="chunk-2",
        page_number=2,
        text="1 窓辺の鉢植えに水をやる。 1 そうへん 2まどべ 3まどへん 4 そうべ",
        source_excerpt="1 窓辺の鉢植えに水をやる。",
    )
    candidate = QuestionSuggestion(
        chunk_id=chunk.id,
        question="窓辺の鉢植えに水をやる。",
        choices=["1 そうへん", "2 まどべ", "3 まどへん", "4 そうべ"],
        answer="",
        answer_key_source="manual",
        rationale="",
        citation_page=2,
        source_excerpt="1 窓辺の鉢植えに水をやる。",
    )

    suggestion = OllamaQuestionWriter(provider).write_fast_first_question(chunk, candidate)

    assert suggestion is not None
    assert suggestion.answer == "2 まどべ"
    assert suggestion.answer_key_source.value == "ai_inferred"
    assert suggestion.rationale == "Qwen picked the closest reading."
    assert suggestion.confidence == 0.8
    assert fake_client.chat_calls[0]["format"] == "json"
    assert fake_client.chat_calls[0]["messages"][0]["content"].endswith(
        RATIONALE_LANGUAGE_INSTRUCTION
    )
    assert "Return only compact JSON with keys target, reading, answer" in (
        fake_client.chat_calls[0]["messages"][0]["content"]
    )
    assert "num_gpu" not in fake_client.chat_calls[0]["options"]
    assert fake_client.pull_calls == 0

def test_ollama_fast_first_question_forwards_cpu_and_keep_alive_options(
    monkeypatch,
) -> None:
    fake_client = RecordingOllamaClient(
        models=["qwen3.5:4b"],
        chat_content='{"answer":"2","rationale":"Qwen picked the answer.","confidence":0.7}',
    )
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
        execution_policy=_cpu_execution_policy(),
    )
    provider._client = fake_client
    chunk = SourceChunk(
        id="chunk-2",
        page_number=2,
        text="Question text. 1 first 2 second 3 third 4 fourth",
        source_excerpt="Question text.",
    )
    candidate = QuestionSuggestion(
        chunk_id=chunk.id,
        question="Question text.",
        choices=["1 first", "2 second", "3 third", "4 fourth"],
        answer="",
        answer_key_source="manual",
        rationale="",
        citation_page=2,
        source_excerpt="Question text.",
    )

    suggestion = OllamaQuestionWriter(provider).write_fast_first_question(
        chunk,
        candidate,
        keep_alive=ollama_transport.RELEASE_AFTER_JOB_KEEP_ALIVE,
    )

    assert suggestion is not None
    assert suggestion.answer == "2 second"
    assert fake_client.chat_calls[0]["keep_alive"] == 0
    assert fake_client.chat_calls[0]["options"]["num_gpu"] == 0
    assert fake_client.pull_calls == 0

def test_ollama_fast_first_question_reports_primary_runtime_failure_without_fallback(
    monkeypatch,
) -> None:
    fake_client = RecordingOllamaClient(
        models=["qwen3.5:4b", "other-model"],
        chat_content='{"answer":"2","rationale":"Unused.","confidence":0.72}',
        fail_models={"qwen3.5:4b": RuntimeError("model requires more memory")},
    )
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
    )
    provider._client = fake_client
    chunk = SourceChunk(
        id="chunk-2",
        page_number=2,
        text="Question text. 1 first 2 second 3 third 4 fourth",
        source_excerpt="Question text.",
    )
    candidate = QuestionSuggestion(
        chunk_id=chunk.id,
        question="Question text.",
        choices=["1 first", "2 second", "3 third", "4 fourth"],
        answer="",
        answer_key_source="manual",
        rationale="",
        citation_page=2,
        source_excerpt="Question text.",
    )

    with pytest.raises(LanguageModelUnavailable, match="model requires more memory"):
        OllamaQuestionWriter(provider).write_fast_first_question(chunk, candidate)

    assert [call["model"] for call in fake_client.chat_calls] == ["qwen3.5:4b"]
    health = provider.health()
    assert health.effective_model == "qwen3.5:4b"
    assert health.fallback_reason is None
    assert fake_client.pull_calls == 0

def test_ollama_fast_first_invalid_json_does_not_mark_model_unusable(
    monkeypatch,
) -> None:
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=["not-json", "not-json", "not-json", "not-json"],
    )
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
    )
    provider._client = fake_client
    chunk = SourceChunk(
        id="chunk-2",
        page_number=2,
        text="Question text. 1 first 2 second 3 third 4 fourth",
        source_excerpt="Question text.",
    )
    candidate = QuestionSuggestion(
        chunk_id=chunk.id,
        question="Question text.",
        choices=["1 first", "2 second", "3 third", "4 fourth"],
        answer="",
        answer_key_source="manual",
        rationale="",
        citation_page=2,
        source_excerpt="Question text.",
    )

    suggestion = OllamaQuestionWriter(provider).write_fast_first_question(chunk, candidate)

    assert suggestion is None
    health = provider.health()
    assert health.available is True
    assert health.effective_model == "qwen3.5:4b"
    assert health.fallback_reason is None
    assert fake_client.pull_calls == 0


def test_ollama_fast_first_retries_invalid_json_with_the_same_model(
    monkeypatch,
) -> None:
    fake_client = SequencedOllamaClient(
        models=["qwen3.5:4b"],
        chat_contents=[
            "not-json",
            '{"answer":"2","rationale":"The second choice matches.","confidence":0.7}',
        ],
    )
    monkeypatch.setattr(ollama_transport, "resolve_ollama_executable", lambda: Path("ollama"))
    provider = OllamaProvider(
        host="http://127.0.0.1:11434",
        model="qwen3.5:4b",
        timeout_seconds=1,
    )
    provider._client = fake_client
    chunk = SourceChunk(
        id="chunk-2",
        page_number=2,
        text="Question text. 1 first 2 second 3 third 4 fourth",
        source_excerpt="Question text.",
    )
    candidate = QuestionSuggestion(
        chunk_id=chunk.id,
        question="Question text.",
        choices=["1 first", "2 second", "3 third", "4 fourth"],
        answer="",
        answer_key_source="manual",
        rationale="",
        citation_page=2,
        source_excerpt="Question text.",
    )

    suggestion = OllamaQuestionWriter(provider).write_fast_first_question(chunk, candidate)

    assert suggestion is not None
    assert suggestion.answer == "2 second"
    assert len(fake_client.chat_calls) == 2
    assert [call["model"] for call in fake_client.chat_calls] == ["qwen3.5:4b", "qwen3.5:4b"]
    assert fake_client.chat_calls[0]["messages"][0]["content"].endswith(
        RATIONALE_LANGUAGE_INSTRUCTION
    )
    assert fake_client.chat_calls[1]["messages"][0]["content"].endswith(
        RATIONALE_LANGUAGE_INSTRUCTION
    )
    assert "Return one JSON object only with answer, rationale, and confidence." in (
        fake_client.chat_calls[1]["messages"][0]["content"]
    )
