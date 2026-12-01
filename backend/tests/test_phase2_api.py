"""Phase 2: speech-provider interface, cached fixed-message audio, and the
text-first /v2/ask + /v2/audio/{id} endpoints."""

import io
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient

import context as ctx
import llm
import main as app_module
import speech
import stt
import tts
import weather as wx
from llm import LlmResult
from stt import TranscriptionResult

client = TestClient(app_module.app)

QUESTION = "गेहूं कब बोएं?"
ANSWER = "नवंबर में बोएं।"


@pytest.fixture(autouse=True)
def _reset_state():
    try:
        app_module.limiter._storage.reset()
    except Exception:
        pass
    wx.clear_cache()
    speech.clear_static_cache()
    app_module.audio_store.clear()
    yield


def _mock_pipeline(monkeypatch, transcript=QUESTION, intent="in_domain", reply=ANSWER):
    calls = {"stt": 0, "llm": [], "tts": []}

    def fake_transcribe(audio_bytes, lang="hi"):
        calls["stt"] += 1
        return TranscriptionResult(text=transcript, metrics_available=False)

    def fake_ask(**kwargs):
        calls["llm"].append(kwargs)
        return LlmResult(intent=intent, reply=reply)

    def fake_tts(text, lang="hi"):
        calls["tts"].append(text)
        return io.BytesIO(b"MP3:" + text.encode("utf-8"))

    monkeypatch.setattr(stt, "transcribe", fake_transcribe)
    monkeypatch.setattr(llm, "ask", fake_ask)
    monkeypatch.setattr(tts, "synthesize", fake_tts)
    monkeypatch.setattr(ctx, "build_context_string", lambda lat=None, lon=None: "CTX")
    return calls


def _ask_v2(audio=True, **data):
    form = {"lang": "hi"}
    form.update(data)
    files = {"audio": ("q.webm", b"fake-audio", "audio/webm")} if audio else None
    return client.post("/v2/ask", files=files, data=form)


# --- Provider interface ------------------------------------------------------

def test_default_providers_are_whisper_and_gtts(monkeypatch):
    monkeypatch.delenv("STT_PROVIDER", raising=False)
    monkeypatch.delenv("TTS_PROVIDER", raising=False)
    assert speech.get_stt().name == "whisper"
    assert speech.get_tts().name == "gtts"


def test_unknown_provider_is_a_clear_error(monkeypatch):
    monkeypatch.setenv("TTS_PROVIDER", "nope")
    with pytest.raises(RuntimeError, match="gtts"):
        speech.get_tts()


def test_tts_provider_returns_mp3_bytes(monkeypatch):
    monkeypatch.setattr(tts, "synthesize", lambda text, lang="hi": io.BytesIO(b"abc"))
    assert speech.get_tts().synthesize("x", "hi") == b"abc"


def test_fixed_messages_are_synthesized_once(monkeypatch):
    calls = []
    monkeypatch.setattr(tts, "synthesize",
                        lambda text, lang="hi": calls.append(text) or io.BytesIO(b"a"))
    assert speech.synthesize_static("फिर से बोलिए", "hi") == b"a"
    assert speech.synthesize_static("फिर से बोलिए", "hi") == b"a"
    assert len(calls) == 1


# --- /v2/ask: text first, audio fetched separately ---------------------------

def test_v2_returns_text_json_and_audio_url(monkeypatch):
    _mock_pipeline(monkeypatch)
    resp = _ask_v2()
    assert resp.status_code == 200
    body = resp.json()
    assert body["transcript"] == QUESTION
    assert body["answer"] == ANSWER
    assert body["turn_type"] == "answer"
    assert body["clarify_reason"] is None
    assert body["record_history"] is True

    audio = client.get(body["audio_url"])
    assert audio.status_code == 200
    assert audio.headers["content-type"] == "audio/mpeg"
    assert audio.content == b"MP3:" + ANSWER.encode("utf-8")


def test_v2_answer_text_arrives_even_when_speech_fails(monkeypatch):
    _mock_pipeline(monkeypatch)

    def boom(text, lang="hi"):
        raise RuntimeError("translate.google.com 429 internal")

    monkeypatch.setattr(tts, "synthesize", boom)
    resp = _ask_v2()
    assert resp.status_code == 200
    assert resp.json()["answer"] == ANSWER

    audio = client.get(resp.json()["audio_url"])
    assert audio.status_code == 502
    assert audio.json()["detail"]["code"] == "tts_failed"
    assert "google" not in audio.text


def test_v2_typed_question_skips_speech_to_text(monkeypatch):
    calls = _mock_pipeline(monkeypatch)
    resp = _ask_v2(audio=False, question="  " + QUESTION + "  ")
    assert resp.status_code == 200
    assert resp.json()["transcript"] == QUESTION
    assert calls["stt"] == 0
    assert calls["llm"][0]["question"] == QUESTION


def test_v2_needs_audio_or_question(monkeypatch):
    _mock_pipeline(monkeypatch)
    resp = _ask_v2(audio=False)
    assert resp.status_code == 400
    assert resp.json()["detail"]["code"] == "question_missing"


def test_v2_rejects_overlong_typed_question(monkeypatch):
    _mock_pipeline(monkeypatch)
    resp = _ask_v2(audio=False, question="क" * (app_module.MAX_QUESTION_CHARS + 1))
    assert resp.status_code == 400
    assert resp.json()["detail"]["code"] == "question_too_long"


def test_v2_low_confidence_turn_uses_cached_fixed_audio(monkeypatch):
    calls = _mock_pipeline(monkeypatch, transcript="..")
    first = _ask_v2(clarify_count="0").json()
    second = _ask_v2(clarify_count="0").json()
    assert first["turn_type"] == "clarify"
    assert first["clarify_reason"] == "low_confidence"
    assert client.get(first["audio_url"]).status_code == 200
    assert client.get(second["audio_url"]).status_code == 200
    assert len(calls["tts"]) == 1  # same fixed message: synthesized once
    assert calls["llm"] == []      # unreliable audio never reaches the AI


def test_v2_give_up_turn_is_not_recorded(monkeypatch):
    _mock_pipeline(monkeypatch, transcript="..")
    body = _ask_v2(clarify_count=str(app_module.MAX_CLARIFY_TURNS)).json()
    assert body["turn_type"] == "answer"
    assert body["record_history"] is False


def test_unknown_audio_id_is_404(monkeypatch):
    resp = client.get("/v2/audio/does-not-exist")
    assert resp.status_code == 404
    assert resp.json()["detail"]["code"] == "audio_not_found"


def test_v2_oversized_request_rejected_early(monkeypatch):
    calls = _mock_pipeline(monkeypatch)
    monkeypatch.setattr(app_module, "MAX_REQUEST_BYTES", 500)
    resp = client.post("/v2/ask",
                       files={"audio": ("q.webm", b"x" * 2000, "audio/webm")},
                       data={"lang": "hi"})
    assert resp.status_code == 413
    assert calls["stt"] == 0


def test_legacy_ask_still_returns_audio_with_headers(monkeypatch):
    _mock_pipeline(monkeypatch)
    resp = client.post("/ask",
                       files={"audio": ("q.webm", b"fake-audio", "audio/webm")},
                       data={"lang": "hi"})
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "audio/mpeg"
    assert resp.headers["X-Turn-Type"] == "answer"


# --- Audio store -------------------------------------------------------------

def test_audio_store_forgets_expired_entries():
    now = [1000.0]
    store = app_module.AudioStore(ttl_seconds=60, max_items=10, clock=lambda: now[0])
    audio_id = store.put("job")
    assert store.get(audio_id) == "job"
    now[0] += 61
    assert store.get(audio_id) is None


def test_audio_store_caps_its_size():
    store = app_module.AudioStore(ttl_seconds=600, max_items=2)
    first = store.put("a")
    store.put("b")
    store.put("c")
    assert store.get(first) is None
    assert len(store) == 2
