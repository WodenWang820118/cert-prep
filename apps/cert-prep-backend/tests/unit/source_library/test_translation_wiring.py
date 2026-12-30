from unittest.mock import Mock

import pytest

from cert_prep_backend.bootstrap import source_library_links
from cert_prep_backend.platform.config import Settings
from cert_prep_backend.platform.errors import LanguageModelUnavailable


@pytest.mark.parametrize('batch', [False, True])
def test_bootstrap_supplies_a_fresh_translator_for_each_operation(monkeypatch, batch):
    factory = Mock(side_effect=lambda *_args, **_kwargs: Mock())
    monkeypatch.setattr(source_library_links, 'OllamaTraditionalChineseTranslator', factory)
    settings, server = Settings(llm_provider='ollama'), Mock()

    adapter = source_library_links.chunk_translator(Mock(), settings, server=server)

    factory.assert_not_called()
    supply = adapter._batch_translator if batch else adapter._translator
    assert supply() is not supply()
    expected = {'server': server, 'keep_alive': '5m'} if batch else {'server': server}
    for call in factory.call_args_list:
        assert call.args == (settings,)
        assert call.kwargs == expected


def test_the_fake_provider_has_no_model_to_translate_with():
    adapter = source_library_links.chunk_translator(Mock(), Settings(llm_provider='fake'))

    for translator in (adapter._translator(), adapter._batch_translator()):
        with pytest.raises(LanguageModelUnavailable):
            translator.translate('原文', source_language='ja')
        assert translator.in_traditional_characters('学校') == '學校'
        translator.release_resources()
