from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
import logging
from typing import Any

import httpx
from ollama import Client, ResponseError

from cert_prep_backend.ai_providers.application.traditional_chinese import to_traditional
from cert_prep_backend.platform.config import Settings
from cert_prep_backend.platform.errors import LanguageModelUnavailable

logger = logging.getLogger(__name__)


TRANSLATION_OPTIONS = {
    'temperature': 0,
    'num_ctx': 2048,
    'num_predict': 512,
}


_SOURCE_LANGUAGES = {
    'en': 'English',
    'ja': 'Japanese',
    'zh-Hans': 'Simplified Chinese',
    'zh-Hant': 'Traditional Chinese',
    'mixed': 'mixed languages',
}


class OllamaTraditionalChineseTranslator:
    def __init__(
        self,
        settings: Settings,
        *,
        keep_alive: str | float | int | None = 0,
        server: Any | None = None,
    ) -> None:
        self._client = Client(
            host=settings.ollama_host,
            timeout=settings.ollama_timeout_seconds,
        )
        self._model = settings.ollama_model
        self._keep_alive = keep_alive
        self._holds_model = False
        self._server = server

    def translate(self, source_text: str, *, source_language: str) -> str:
        language = _SOURCE_LANGUAGES.get(source_language)
        source_instruction = (
            f'The source language is {language}. '
            if language is not None
            else 'Detect the source language. '
        )
        self._holds_model = self._keep_alive != 0
        with self._while_server_in_use(), _naming_a_missing_model():
            response = self._client.chat(
                model=self._model,
                messages=[
                    {
                        'role': 'system',
                        'content': (
                            f'{source_instruction}'
                            'Translate the source text into natural Traditional Chinese '
                            'used in Taiwan. Return only the translation. Preserve names, numbers, and meaning.'
                        ),
                    },
                    {'role': 'user', 'content': source_text},
                ],
                options=self._options(),
                think=False,
                stream=False,
                keep_alive=self._keep_alive,
            )
        if self._server is not None:
            # The first call loads the model; the server checks on which device it runs.
            self._server.after_model_load()
        return to_traditional(str(response.message.content or '').strip())

    def in_traditional_characters(self, chinese_text: str) -> str:
        return to_traditional(chinese_text)

    def release_resources(self) -> None:
        """Unload a model that stayed loaded between texts; without it nothing is lost."""

        if not self._holds_model:
            return
        self._holds_model = False
        try:
            with self._while_server_in_use():
                self._client.generate(model=self._model, keep_alive=0)
        except Exception as error:
            logger.warning('The translation model was not unloaded: %s', error)

    def _options(self) -> dict[str, int]:
        """The fixed translation options, plus ``num_gpu=0`` when the choice is CPU.

        A machine with no GPU whose choice is still Auto keeps the options unchanged.
        The override is read per call, the same decision generation uses.
        """

        options = dict(TRANSLATION_OPTIONS)
        server = self._server
        if server is not None and server.cpu_request_override():
            options['num_gpu'] = 0
        return options

    @contextmanager
    def _while_server_in_use(self) -> Iterator[None]:
        """Count this request against an owned server. No server means no admission."""

        server = self._server
        if server is None:
            yield
            return
        with server.admission():
            yield


@contextmanager
def _naming_a_missing_model() -> Iterator[None]:
    """No server or no such model is one error for every text; a time-out is about this one."""

    try:
        yield
    except httpx.TimeoutException:
        raise
    except (ConnectionError, httpx.TransportError) as error:
        raise LanguageModelUnavailable(f'Ollama unavailable: {error}') from error
    except ResponseError as error:
        if error.status_code != 404:
            raise
        raise LanguageModelUnavailable('model not found') from error


class NoTraditionalChineseTranslator:
    """For the fake provider, which has no model to call."""

    def translate(self, source_text: str, *, source_language: str) -> str:
        del source_text, source_language
        raise LanguageModelUnavailable('The fake provider has no model to translate with.')

    def in_traditional_characters(self, chinese_text: str) -> str:
        return to_traditional(chinese_text)

    def release_resources(self) -> None:
        return None
