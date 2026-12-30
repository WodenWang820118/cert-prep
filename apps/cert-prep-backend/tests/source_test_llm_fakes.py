from cert_prep_backend.authoring.domain.models import (
    FoundQuestions,
    QuestionSuggestion,
    SourceChunk,
)
from cert_prep_backend.ai_providers.domain.provider import ProviderHealth
from cert_prep_backend.platform.errors import LanguageModelUnavailable
from cert_prep_contracts.llm import GenerationAttribution


class FakeQuestionWriter:
    provider = "question-writer"
    model = "gemma4:12b"

    def health(self) -> ProviderHealth:
        return ProviderHealth(
            provider=self.provider,
            model=self.model,
            available=True,
            detail="test provider",
        )

    def write_questions(
        self, chunks: list[SourceChunk] | tuple[SourceChunk, ...], limit: int
    ) -> list[QuestionSuggestion]:
        suggestions = [
            QuestionSuggestion(
                chunk_id=chunk.id,
                question=f"JLPT question {chunk.page_number}: choose the correct word.",
                choices=["A correct", "B wrong"],
                answer="A correct",
                answer_key_source="ai_inferred",
                rationale="OCR text identifies A as the correct option.",
                citation_page=chunk.page_number,
                source_excerpt=f"JLPT question {chunk.page_number}: choose the correct word.",
            )
            for chunk in chunks
        ]
        return suggestions[:limit]

    def write_fast_first_question(
        self,
        source_chunk: SourceChunk,
        candidate: QuestionSuggestion,
    ) -> QuestionSuggestion | None:
        return QuestionSuggestion(
            chunk_id=source_chunk.id,
            question=candidate.question,
            choices=candidate.choices,
            answer=candidate.choices[0] if candidate.choices else "",
            answer_key_source="ai_inferred",
            rationale="Test provider inferred the first visible choice.",
            citation_page=source_chunk.page_number,
            source_excerpt=candidate.source_excerpt,
            confidence=0.8,
            source_order=candidate.source_order,
            source_question_number=candidate.source_question_number,
            item_kind=candidate.item_kind,
            group_key=candidate.group_key,
            group_prompt=candidate.group_prompt,
            passage=candidate.passage,
        )


class MissingModelQuestionWriter(FakeQuestionWriter):
    model = "qwen3.5:4b"

    def health(self) -> ProviderHealth:
        return ProviderHealth(
            provider="ollama",
            model=self.model,
            available=False,
            detail="model not found",
            unavailable_reason="model_missing",
        )

    def write_questions(
        self, chunks: list[SourceChunk] | tuple[SourceChunk, ...], limit: int
    ) -> list[QuestionSuggestion]:
        raise AssertionError("background worker should not call a missing model")


class FailingQuestionWriter(FakeQuestionWriter):
    def write_questions(
        self, chunks: list[SourceChunk] | tuple[SourceChunk, ...], limit: int
    ) -> list[QuestionSuggestion]:
        raise AssertionError("notice pages should not enqueue background question jobs")


class FastFirstCompletionQuestionWriter(FakeQuestionWriter):
    provider = "ollama"
    model = "qwen3.5:4b"

    def __init__(self) -> None:
        self.fast_first_calls: list[dict] = []
        self.reasoning_calls: list[dict] = []

    def write_fast_first_question(
        self,
        source_chunk: SourceChunk,
        candidate: QuestionSuggestion,
    ) -> QuestionSuggestion | None:
        self.fast_first_calls.append(
            {
                "page_numbers": [source_chunk.page_number],
                "question": candidate.question,
            }
        )
        return super().write_fast_first_question(source_chunk, candidate)

    def write_reasoning_questions(
        self,
        chunks: list[SourceChunk] | tuple[SourceChunk, ...],
        limit: int,
        *,
        num_ctx: int,
        num_predict: int,
    ) -> FoundQuestions:
        self.reasoning_calls.append(
            {
                "page_numbers": [chunk.page_number for chunk in chunks],
                "limit": limit,
                "num_ctx": num_ctx,
                "num_predict": num_predict,
            }
        )
        raise AssertionError("fast-first completion should run before reasoning fallback")

    def write_questions(
        self, chunks: list[SourceChunk] | tuple[SourceChunk, ...], limit: int
    ) -> list[QuestionSuggestion]:
        raise AssertionError("background hybrid path should use fast-first reasoning")


class InvalidJsonReasoningQuestionWriter(FakeQuestionWriter):
    provider = "ollama"
    model = "qwen3.5:4b"

    def write_fast_first_question(
        self,
        source_chunk: SourceChunk,
        candidate: QuestionSuggestion,
    ) -> QuestionSuggestion | None:
        return None

    def write_reasoning_questions(
        self,
        chunks: list[SourceChunk] | tuple[SourceChunk, ...],
        limit: int,
        *,
        num_ctx: int,
        num_predict: int,
    ) -> FoundQuestions:
        raise LanguageModelUnavailable("Ollama returned invalid JSON.")

    def write_questions(
        self, chunks: list[SourceChunk] | tuple[SourceChunk, ...], limit: int
    ) -> list[QuestionSuggestion]:
        raise AssertionError("background hybrid path should not retry full generation")


class TimeoutReasoningQuestionWriter(InvalidJsonReasoningQuestionWriter):
    def write_reasoning_questions(
        self,
        chunks: list[SourceChunk] | tuple[SourceChunk, ...],
        limit: int,
        *,
        num_ctx: int,
        num_predict: int,
    ) -> FoundQuestions:
        raise LanguageModelUnavailable("Provider transient generation error: timed out")


class ReleaseRecordingProvider(FakeQuestionWriter):
    provider = "future-provider"
    model = "future-model"

    @property
    def starts_on_generation(self) -> bool:
        return True

    def __init__(self) -> None:
        self.release_calls = 0

    def reset_generation_attribution(self) -> None:
        return None

    def generation_attribution(self) -> GenerationAttribution:
        return GenerationAttribution(
            effective_provider="future-provider",
            effective_model="future-model-fallback",
            fallback_reason=(
                "Available system RAM is below the primary requirement; "
                "using fallback future-model-fallback."
            ),
        )

    def health(self) -> ProviderHealth:
        return ProviderHealth(
            provider=self.provider,
            model=self.model,
            available=False,
            detail="Provider runtime is not running.",
            unavailable_reason="provider_not_running",
        )

    def release_resources(self) -> None:
        self.release_calls += 1


class ReleaseKeepAliveRecordingOllamaProvider(FakeQuestionWriter):
    provider = "ollama"
    model = "qwen3.5:4b"

    def __init__(self) -> None:
        self.fast_first_keep_alive_values: list[str | float | int | None] = []
        self.reasoning_keep_alive_values: list[str | float | int | None] = []

    def background_generation_kwargs(self) -> dict[str, int]:
        return {"keep_alive": 0}

    def write_fast_first_question(
        self,
        source_chunk: SourceChunk,
        candidate: QuestionSuggestion,
        *,
        keep_alive: str | float | int | None = None,
    ) -> QuestionSuggestion | None:
        self.fast_first_keep_alive_values.append(keep_alive)
        return None

    def write_reasoning_questions(
        self,
        chunks: list[SourceChunk] | tuple[SourceChunk, ...],
        limit: int,
        *,
        num_ctx: int,
        num_predict: int,
        keep_alive: str | float | int | None = None,
    ) -> FoundQuestions:
        self.reasoning_keep_alive_values.append(keep_alive)
        if not chunks or limit <= 0:
            return FoundQuestions([], is_complete=False)
        chunk = chunks[0]
        suggestion = QuestionSuggestion(
            chunk_id=chunk.id,
            question=f"JLPT question {chunk.page_number}: choose the correct word.",
            choices=["A correct", "B wrong"],
            answer="A correct",
            answer_key_source="ai_inferred",
            rationale="OCR text identifies A as the correct option.",
            citation_page=chunk.page_number,
            source_excerpt=f"JLPT question {chunk.page_number}: choose the correct word.",
        )
        return FoundQuestions([suggestion], is_complete=False)

    def write_questions(
        self, chunks: list[SourceChunk] | tuple[SourceChunk, ...], limit: int
    ) -> list[QuestionSuggestion]:
        raise AssertionError("background hybrid path should use fast-first reasoning")
