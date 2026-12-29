"""The language model of a generation that the learner can cancel."""

from __future__ import annotations

from collections.abc import Callable
from typing import TypeVar

from cert_prep_backend.ai_providers.domain.provider import JsonChat, JsonChatProvider
from cert_prep_backend.platform.errors import LanguageModelUnavailable

T = TypeVar("T")


class CancelableModel:
    """Looks before each call whether the generation was canceled: writing questions can take
    many calls, and each up to a minute. A call that runs ends first."""

    def __init__(
        self, model: JsonChatProvider, ensure_not_canceled: Callable[[], None]
    ) -> None:
        self._model = model
        self._ensure_not_canceled = ensure_not_canceled

    def json_chat_session(self, operation: Callable[[JsonChat], T]) -> T:
        def until_canceled(chat: JsonChat) -> T:
            def ask(*args, **kwargs) -> object:
                self._ensure_not_canceled()
                return chat(*args, **kwargs)

            return operation(ask)

        try:
            return self._model.json_chat_session(until_canceled)
        except LanguageModelUnavailable:
            # A session reports whatever ends it as a failure of the model.
            self._ensure_not_canceled()
            raise
