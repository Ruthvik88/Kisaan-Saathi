"""Phase 1 hardening tests: non-blocking /ask, safe errors, request size
guard, CORS, forecast-aware context, and LLM output parsing."""

import asyncio
import io
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient

import context as ctx
import llm
import main as app_module
import stt
import tts
import weather as wx
from llm import LlmOutputError, LlmResult, parse_llm_output
from stt import TranscriptionResult

client = TestClient(app_module.app)

FAKE_RAW = {
    "current": {"temperature_2m": 31.0, "relative_humidity_2m": 62.0,
                "precipitation": 0.0, "weather_code": 0,
                "wind_speed_10m": 12.0, "time": "2026-10-11T14:30"},
    "daily": {"time": ["2026-10-11", "2026-10-12"],
              "weather_code": [0, 61],
              "temperature_2m_max": [31.0, 29.0],
              "temperature_2m_min": [18.0, 17.0],
              "precipitation_sum": [0.0, 12.5],
              "precipitation_probability_max": [10.0, 70.0],
              "wind_speed_10m_max": [12.0, 15.0]},
}


@pytest.fixture(autouse=True)
def _reset_state():
    try:
        app_module.limiter._storage.reset()
    except Exception:
        pass
    wx.clear_cache()
    yield


def _in_event_loop() -> bool:
    try:
        asyncio.get_running_loop()
        return True
    except RuntimeError:
        return False


def _ask(**data):
    form = {"lang": "hi"}
    form.update(data)
    return client.post("/ask",
                       files={"audio": ("q.webm", b"fake-audio", "audio/webm")},
                       data=form)


def _mock_pipeline(monkeypatch, seen=None):
    seen = seen if seen is not None else {}

    def fake_transcribe(audio_bytes, lang="hi"):
        seen["stt_in_loop"] = _in_event_loop()
        return TranscriptionResult(text="आज मौसम कैसा रहेगा?", metrics_available=False)

    def fake_ask(question, lang, context_block, history=None,
                 best_effort=False, farm_block=""):
        seen["llm_in_loop"] = _in_event_loop()
        return LlmResult(intent="in_domain", reply="आज मौसम साफ रहेगा।")

    def fake_tts(text, lang="hi"):
        seen["tts_in_loop"] = _in_event_loop()
        return io.BytesIO(b"fake-audio")

    def fake_ctx(lat=None, lon=None):
        seen["ctx_in_loop"] = _in_event_loop()
        return "CTX"

    monkeypatch.setattr(stt, "transcribe", fake_transcribe)
    monkeypatch.setattr(llm, "ask", fake_ask)
    monkeypatch.setattr(tts, "synthesize", fake_tts)
    monkeypatch.setattr(ctx, "build_context_string", fake_ctx)
    return seen


# --- /ask must not block the event loop -------------------------------------

def test_ask_runs_blocking_work_off_the_event_loop(monkeypatch):
    seen = _mock_pipeline(monkeypatch)
    resp = _ask()
    assert resp.status_code == 200
    assert seen == {
        "stt_in_loop": False,
        "ctx_in_loop": False,
        "llm_in_loop": False,
        "tts_in_loop": False,
    }


# --- Errors never leak upstream exception text ------------------------------

def test_stt_failure_returns_code_without_upstream_text(monkeypatch):
    _mock_pipeline(monkeypatch)

    def boom(audio_bytes, lang="hi"):
        raise RuntimeError("upstream said: invalid key sk-SECRET123")

    monkeypatch.setattr(stt, "transcribe", boom)
    resp = _ask()
    assert resp.status_code == 502
    body = resp.json()
    assert body["detail"]["code"] == "stt_failed"
    assert "SECRET" not in resp.text


def test_llm_failure_returns_code_without_upstream_text(monkeypatch):
    _mock_pipeline(monkeypatch)

    def boom(**kwargs):
        raise RuntimeError("quota exceeded for project 12345")

    monkeypatch.setattr(llm, "ask", boom)
    resp = _ask()
    assert resp.status_code == 502
    assert resp.json()["detail"]["code"] == "llm_failed"
    assert "12345" not in resp.text


def test_tts_failure_returns_code_without_upstream_text(monkeypatch):
    _mock_pipeline(monkeypatch)

    def boom(text, lang="hi"):
        raise RuntimeError("translate.google.com 429 internal")

    monkeypatch.setattr(tts, "synthesize", boom)
    resp = _ask()
    assert resp.status_code == 502
    assert resp.json()["detail"]["code"] == "tts_failed"
    assert "google" not in resp.text


def test_rate_limit_response_has_code(monkeypatch):
    _mock_pipeline(monkeypatch)
    limit = int(os.getenv("RATE_LIMIT_ASK", "10/minute").split("/")[0])
    for _ in range(limit):
        _ask()
    resp = _ask()
    assert resp.status_code == 429
    assert resp.json()["code"] == "rate_limited"


# --- Give-up turns must not enter follow-up history -------------------------

def test_give_up_answer_is_marked_not_for_history(monkeypatch):
    _mock_pipeline(monkeypatch)
    monkeypatch.setattr(stt, "transcribe", lambda audio_bytes, lang="hi":
                        TranscriptionResult(text="..", metrics_available=False))
    resp = _ask(clarify_count=str(app_module.MAX_CLARIFY_TURNS))
    assert resp.status_code == 200
    assert resp.headers["X-Turn-Type"] == "answer"
    assert resp.headers["X-Record-History"] == "0"


def test_real_answer_is_recorded_and_header_is_exposed(monkeypatch):
    _mock_pipeline(monkeypatch)
    allowed = app_module.ALLOWED_ORIGINS[0]
    resp = client.post("/ask",
                       files={"audio": ("q.webm", b"fake-audio", "audio/webm")},
                       data={"lang": "hi"}, headers={"Origin": allowed})
    assert resp.headers.get("X-Record-History", "1") == "1"
    assert "X-Record-History" in resp.headers["access-control-expose-headers"]


# --- Oversized uploads are rejected before the body is parsed ---------------

def test_oversized_request_rejected_early(monkeypatch):
    seen = _mock_pipeline(monkeypatch)
    monkeypatch.setattr(app_module, "MAX_REQUEST_BYTES", 500)
    resp = client.post("/ask",
                       files={"audio": ("q.webm", b"x" * 2000, "audio/webm")},
                       data={"lang": "hi"})
    assert resp.status_code == 413
    assert resp.json()["detail"]["code"] == "audio_too_large"
    assert "stt_in_loop" not in seen


# --- CORS: no credentials are used, so none are allowed ---------------------

def test_cors_does_not_allow_credentials():
    allowed = app_module.ALLOWED_ORIGINS[0]
    resp = client.options("/ask", headers={
        "Origin": allowed,
        "Access-Control-Request-Method": "POST",
    })
    assert resp.headers.get("access-control-allow-origin") == allowed
    assert "access-control-allow-credentials" not in resp.headers


# --- Weather context: real location + forecast, never a Bangalore default ---

def test_context_without_location_does_not_guess_a_place(monkeypatch):
    def no_network(lat, lon):
        raise AssertionError("must not fetch weather without a location")

    monkeypatch.setattr(wx, "fetch_forecast", no_network)
    text = ctx.build_context_string(lat=None, lon=None)
    assert "Bangalore" not in text
    assert "LOCATION NOT SET" in text
    assert "MSP DATA" in text


def test_context_with_location_includes_forecast(monkeypatch):
    monkeypatch.setattr(wx, "fetch_forecast", lambda lat, lon: FAKE_RAW)
    text = ctx.build_context_string(lat=17.38, lon=78.48)
    assert "31.0" in text            # current temperature
    assert "2026-10-12" in text      # tomorrow's forecast row
    assert "70%" in text             # tomorrow's rain chance
    assert "12.5" in text            # tomorrow's rainfall mm


def test_context_reuses_cached_weather(monkeypatch):
    import requests

    def no_direct_http(*args, **kwargs):
        raise AssertionError("context must go through weather.get_weather_pack")

    monkeypatch.setattr(requests, "get", no_direct_http)
    calls = []
    monkeypatch.setattr(wx, "fetch_forecast",
                        lambda lat, lon: calls.append(1) or FAKE_RAW)
    text = ctx.build_context_string(lat=17.38, lon=78.48)
    client.get("/weather", params={"lat": 17.38, "lon": 78.48})
    assert "31.0" in text
    assert len(calls) == 1


def test_context_weather_failure_is_soft_and_generic(monkeypatch):
    def boom(lat, lon):
        raise RuntimeError("connection reset by api.open-meteo.com")

    monkeypatch.setattr(wx, "fetch_forecast", boom)
    text = ctx.build_context_string(lat=17.38, lon=78.48)
    assert "WEATHER: UNAVAILABLE" in text
    assert "open-meteo" not in text


# --- MSP data: machine-readable date + marketing season per crop ------------

def test_msp_data_as_of_is_iso_date_and_seasons_are_named():
    from datetime import date

    msp = ctx.get_msp_data()
    date.fromisoformat(msp["data_as_of"])  # raises if not YYYY-MM-DD
    for crop in msp["crops"]:
        assert crop.get("marketing_season"), crop["crop_name"]


def test_msp_endpoint_exposes_marketing_season():
    body = client.get("/msp").json()
    assert body["data_as_of"]
    assert all(c.get("marketing_season") for c in body["crops"])


# --- LLM output: never speak raw JSON ---------------------------------------

def test_truncated_json_raises_instead_of_being_spoken():
    with pytest.raises(LlmOutputError):
        parse_llm_output('{"intent": "in_domain", "reply": "आज बारिश')


def test_json_with_empty_reply_raises():
    with pytest.raises(LlmOutputError):
        parse_llm_output('{"intent": "in_domain", "reply": ""}')


def test_ask_tries_next_model_when_output_is_unusable(monkeypatch):
    import google.generativeai as genai

    outputs = {
        llm.MODEL_CANDIDATES[0]: '{"intent": "in_domain", "reply": "आज',
        llm.MODEL_CANDIDATES[1]: '{"intent": "in_domain", "reply": "ठीक है।"}',
    }

    class FakeModel:
        def __init__(self, model_name, **kwargs):
            self.model_name = model_name

        def generate_content(self, content):
            return type("R", (), {"text": outputs[self.model_name]})()

    monkeypatch.setattr(llm, "_ensure_configured", lambda: None)
    monkeypatch.setattr(genai, "GenerativeModel", FakeModel)
    result = llm.ask("सवाल", "hi", "CTX")
    assert result.reply == "ठीक है।"
