"""Phase 2: Gemini via the google-genai SDK with a strict JSON schema."""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import llm
from google.genai import errors


class FakeModels:
    """Stands in for client.models; records every call."""

    def __init__(self, outputs):
        self.outputs = outputs  # model name -> text, or an exception to raise
        self.calls = []

    def generate_content(self, *, model, contents, config=None):
        self.calls.append({"model": model, "contents": contents, "config": config})
        out = self.outputs[model]
        if isinstance(out, Exception):
            raise out
        return type("R", (), {"text": out})()


def _use_fake(monkeypatch, outputs):
    models = FakeModels(outputs)
    fake_client = type("C", (), {"models": models})()
    monkeypatch.setattr(llm, "_get_client", lambda: fake_client)
    return models


def test_ask_sends_strict_json_schema_and_system_prompt(monkeypatch):
    models = _use_fake(monkeypatch, {
        llm.MODEL_CANDIDATES[0]: '{"intent": "in_domain", "reply": "ठीक है।"}',
    })
    result = llm.ask("सवाल", "hi", "CTX-BLOCK")

    assert result == llm.LlmResult(intent="in_domain", reply="ठीक है।")
    config = models.calls[0]["config"]
    assert config.response_mime_type == "application/json"
    schema = config.response_json_schema
    assert schema["properties"]["intent"]["enum"] == list(llm.VALID_INTENTS)
    assert set(schema["required"]) == {"intent", "reply"}
    assert "CTX-BLOCK" in config.system_instruction
    assert models.calls[0]["contents"] == "सवाल"


def test_ask_moves_to_next_model_on_server_error(monkeypatch):
    models = _use_fake(monkeypatch, {
        llm.MODEL_CANDIDATES[0]: errors.ServerError(503, {"error": {"message": "overloaded"}}),
        llm.MODEL_CANDIDATES[1]: '{"intent": "ambiguous", "reply": "कौन सी फसल?"}',
    })
    result = llm.ask("सवाल", "hi", "CTX")
    assert result.intent == "ambiguous"
    assert [c["model"] for c in models.calls] == llm.MODEL_CANDIDATES[:2]


def test_ask_fails_fast_on_auth_error(monkeypatch):
    models = _use_fake(monkeypatch, {
        llm.MODEL_CANDIDATES[0]: errors.ClientError(403, {"error": {"message": "PERMISSION_DENIED"}}),
        llm.MODEL_CANDIDATES[1]: '{"intent": "in_domain", "reply": "x"}',
    })
    with pytest.raises(errors.ClientError):
        llm.ask("सवाल", "hi", "CTX")
    assert len(models.calls) == 1


def test_ask_treats_blocked_response_as_unusable(monkeypatch):
    # A safety-blocked response has text=None; it must not crash or be spoken.
    _use_fake(monkeypatch, {
        llm.MODEL_CANDIDATES[0]: None,
        llm.MODEL_CANDIDATES[1]: '{"intent": "in_domain", "reply": "ठीक है।"}',
    })
    assert llm.ask("सवाल", "hi", "CTX").reply == "ठीक है।"


def test_ask_raises_when_every_model_fails(monkeypatch):
    _use_fake(monkeypatch, {
        name: errors.ServerError(500, {"error": {"message": "boom"}})
        for name in llm.MODEL_CANDIDATES
    })
    with pytest.raises(errors.ServerError):
        llm.ask("सवाल", "hi", "CTX")


def test_missing_api_key_is_a_clear_error(monkeypatch):
    monkeypatch.setattr(llm, "_client", None)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="GEMINI_API_KEY"):
        llm._get_client()


def test_old_sdk_is_no_longer_imported():
    src = open(llm.__file__, encoding="utf-8").read()
    assert "google.generativeai" not in src


def test_client_uses_v1beta_where_model_aliases_exist(monkeypatch):
    # The SDK defaults to v1, which does not serve "-latest" aliases.
    from google import genai

    seen = {}
    monkeypatch.setattr(genai, "Client", lambda **kw: seen.update(kw) or object())
    monkeypatch.setattr(llm, "_client", None)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    llm._get_client()
    assert seen["http_options"].api_version == "v1beta"
    assert seen["http_options"].timeout == llm.LLM_TIMEOUT_MS


def test_retired_model_names_are_not_tried():
    assert "gemini-2.5-flash-lite" not in llm.MODEL_CANDIDATES
