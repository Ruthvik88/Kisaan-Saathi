"""
Speech providers behind a small interface, so a provider can be swapped
without touching main.py.

Today there is one provider of each kind:
  STT_PROVIDER=whisper  (stt.py: Groq whisper-large-v3-turbo or OpenAI whisper-1)
  TTS_PROVIDER=gtts     (tts.py: gTTS)

To add one (for example Sarvam or Bhashini for better Telugu/Kannada), write
a class with a `name` and a `transcribe` or `synthesize` method matching the
Protocols below, add it to STT_PROVIDERS / TTS_PROVIDERS, and set the env var.

synthesize_static() caches audio for the fixed messages (please repeat /
giving up) so they are generated once per process instead of on every turn.
"""

import os
import threading
from typing import Protocol

import stt
import tts


class SpeechToText(Protocol):
    name: str

    def transcribe(self, audio_bytes: bytes, lang: str) -> stt.TranscriptionResult: ...


class TextToSpeech(Protocol):
    name: str

    def synthesize(self, text: str, lang: str) -> bytes:
        """Return MP3 bytes."""
        ...


class WhisperSTT:
    name = "whisper"

    def transcribe(self, audio_bytes: bytes, lang: str) -> stt.TranscriptionResult:
        # Looked up at call time so tests can stub stt.transcribe.
        return stt.transcribe(audio_bytes, lang=lang)


class GttsTTS:
    name = "gtts"

    def synthesize(self, text: str, lang: str) -> bytes:
        return tts.synthesize(text=text, lang=lang).getvalue()


STT_PROVIDERS = {"whisper": WhisperSTT}
TTS_PROVIDERS = {"gtts": GttsTTS}


def _pick(env_var: str, default: str, registry: dict):
    name = os.getenv(env_var, default).strip().lower()
    if name not in registry:
        raise RuntimeError(
            f"{env_var}={name!r} is not supported. Use one of: {', '.join(sorted(registry))}"
        )
    return registry[name]()


def get_stt() -> SpeechToText:
    return _pick("STT_PROVIDER", "whisper", STT_PROVIDERS)


def get_tts() -> TextToSpeech:
    return _pick("TTS_PROVIDER", "gtts", TTS_PROVIDERS)


# --- Cached audio for fixed messages ----------------------------------------

_STATIC_CACHE_MAX = 64  # 5 languages x 4 messages fits with room to spare
_static_cache: dict = {}
_static_lock = threading.Lock()


def synthesize_static(text: str, lang: str) -> bytes:
    """MP3 for a fixed, server-authored message, generated once and reused.

    Only for text the server wrote (clarify_messages.py), never for AI
    answers or anything the client sent.
    """
    provider = get_tts()
    key = (provider.name, lang, text)
    with _static_lock:
        cached = _static_cache.get(key)
    if cached is not None:
        return cached
    audio = provider.synthesize(text, lang)
    with _static_lock:
        if len(_static_cache) >= _STATIC_CACHE_MAX:
            _static_cache.pop(next(iter(_static_cache)))
        _static_cache[key] = audio
    return audio


def clear_static_cache() -> None:
    with _static_lock:
        _static_cache.clear()
