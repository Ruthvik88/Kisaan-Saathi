"""
FastAPI backend for Kisaan Saathi voice assistant.

POST /v2/ask (current client) runs the same flow as /ask below, but returns
JSON right after the answer text is ready:
  {"transcript", "answer", "turn_type", "clarify_reason", "record_history",
   "audio_url"}
Speech is generated in a background thread meanwhile; the client fetches it
from GET /v2/audio/{id}. A speech failure therefore never hides the answer
text. /v2/ask also accepts a typed `question` instead of `audio` (no STT).

POST /ask (legacy, kept for older cached clients) flow:
  1. Receive audio (webm) + lang + pincode + optional history/clarify_count
  2. Transcribe with Whisper verbose_json (stt.py) -> TranscriptionResult
  3. Assess reliability (confidence.py). If unreliable and under the clarify
     limit: SKIP the LLM, return a static localized "please repeat" message
     (clarify_messages.py) with X-Turn-Type=clarify,
     X-Clarify-Reason=low_confidence.
  4. Build weather+MSP context (context.py)
  5. Get Gemini intent + reply (llm.py), passing history as context data
  6. Map intent -> turn type: in_domain = "answer"; ambiguous/out_of_domain
     = "clarify" (under the limit) with matching reason
  7. Synthesize to speech (tts.py)
  8. Return audio/mpeg stream with base64-encoded transcript/answer headers
     plus X-Turn-Type ("answer" | "clarify") and, for clarify turns,
     X-Clarify-Reason ("low_confidence" | "ambiguous" | "out_of_domain")

The server is STATELESS: the client keeps the conversation and sends it
with each request as a JSON string. Unreliable transcripts are NEVER added
to history (the client is instructed to skip them too).

Error handling rule: STT/LLM/TTS failures raise HTTPException(502), they do
NOT return a fake "sorry" message with 200 OK. The frontend must be able to
distinguish real answers from failures.

/ask errors use detail={"code": ..., "message": ...}. The code is a stable
machine-readable value the frontend maps to a message in the farmer's
language; the message is generic English for logs/debugging. Upstream
exception text is logged server-side and NEVER sent to the client (it can
contain provider details, quotas or key fragments).

All blocking work (Whisper, Gemini, gTTS, weather HTTP) runs in the
threadpool so one slow request never stalls the event loop for everyone.
"""

import asyncio
import base64
import json
import logging
import os
import secrets
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="Kisaan Saathi API", version="1.2.0")


def _parse_allowed_origins(raw: str | None) -> list:
    """Parse ALLOWED_ORIGINS (comma-separated) into a clean origin list."""
    if not raw:
        raw = "http://localhost:5173,http://127.0.0.1:5173"
    origins = []
    for entry in raw.split(","):
        entry = entry.strip().rstrip("/")
        if entry:
            origins.append(entry)
    if not origins:
        origins = ["http://localhost:5173", "http://127.0.0.1:5173"]
    return origins


ALLOWED_ORIGINS = _parse_allowed_origins(os.getenv("ALLOWED_ORIGINS"))
logger.info("CORS allowed origins: %s", ALLOWED_ORIGINS)

# --- CORS ---
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    # No cookies or auth headers are used, so credentials stay disallowed.
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    # expose_headers is REQUIRED — without it the browser's fetch() will
    # silently hide these headers from JavaScript even though the server
    # sends them.
    expose_headers=["X-Transcript", "X-Answer", "X-Turn-Type", "X-Clarify-Reason",
                    "X-Record-History"],
)

# --- Rate limiting (POST /ask only; / and /health are NOT limited so Render
# and uptime monitors can ping /health freely). Client IP comes from the
# X-Forwarded-For header when uvicorn runs with --proxy-headers behind
# Render's proxy (see README Deployment section).
RATE_LIMIT_ASK = os.getenv("RATE_LIMIT_ASK", "10/minute")
limiter = Limiter(key_func=get_remote_address)
app.state.limiter = limiter


async def _rate_limit_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={
            "detail": "Too many requests. Please wait a minute and try again.",
            "code": "rate_limited",
        },
    )


app.add_exception_handler(RateLimitExceeded, _rate_limit_handler)

VALID_LANGS = {"te", "hi", "kn", "ta", "en"}
MAX_AUDIO_SIZE = 15 * 1024 * 1024  # 15 MB
# Whole multipart body for /ask: audio plus small form fields. Checked from
# Content-Length BEFORE the body is parsed, so an oversized upload is never
# read into memory or spooled to disk.
MAX_REQUEST_BYTES = MAX_AUDIO_SIZE + 64 * 1024
ASK_PATHS = ("/ask", "/v2/ask")
# Typed questions (v2): same cap as one history entry.
MAX_QUESTION_CHARS = 500


def _fail(status: int, code: str, message: str):
    """Raise an HTTPException with a stable error code (see module doc)."""
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


@app.middleware("http")
async def _limit_ask_body(request: Request, call_next):
    if request.method == "POST" and request.url.path in ASK_PATHS:
        length = request.headers.get("content-length")
        try:
            too_big = length is not None and int(length) > MAX_REQUEST_BYTES
        except ValueError:
            too_big = False
        if too_big:
            return JSONResponse(
                status_code=413,
                content={"detail": {
                    "code": "audio_too_large",
                    "message": "Recording is too large. Please ask a shorter question.",
                }},
            )
    return await call_next(request)

# Max clarification rounds per conversation before we stop asking and give
# a final answer instead. Overridable via env for calibration.
MAX_CLARIFY_TURNS = int(os.getenv("MAX_CLARIFY_TURNS", "2"))

# History validation limits.
MAX_HISTORY_ENTRIES = 6
MAX_HISTORY_TEXT_CHARS = 500
VALID_HISTORY_ROLES = ("user", "assistant")


@app.get("/")
def root():
    return {"status": "ok", "service": "Kisaan Saathi API"}


@app.get("/health")
def health():
    return {"status": "healthy"}


@app.get("/weather")
@limiter.limit(RATE_LIMIT_ASK)
def weather_endpoint(request: Request, lat: float = 12.97, lon: float = 77.59,
                     lang: str = "hi"):
    """
    7-day weather pack for the Weather screen. Fails SOFT on upstream
    errors (502 with a generic message, never raw upstream text).
    """
    from weather import get_weather_pack, validate_lat_lon

    if lang not in VALID_LANGS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid language '{lang}'. Must be one of: {', '.join(sorted(VALID_LANGS))}",
        )
    try:
        lat_f, lon_f = validate_lat_lon(lat, lon)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    try:
        return get_weather_pack(lat_f, lon_f, lang)
    except Exception as exc:
        logger.warning("Weather pack failed for (%s, %s): %s", lat_f, lon_f, exc)
        raise HTTPException(
            status_code=502,
            detail="Weather data is unavailable right now. Please try again later.",
        )


@app.get("/weather/speech")
@limiter.limit(RATE_LIMIT_ASK)
def weather_speech_endpoint(request: Request, lat: float = 12.97,
                            lon: float = 77.59, lang: str = "hi"):
    """
    Spoken weather summary (audio/mpeg). The server builds the text from
    fetched data + static templates only — there is deliberately NO endpoint
    that speaks arbitrary client-supplied text.
    """
    from weather import build_spoken_summary, get_weather_pack, validate_lat_lon

    if lang not in VALID_LANGS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid language '{lang}'. Must be one of: {', '.join(sorted(VALID_LANGS))}",
        )
    try:
        lat_f, lon_f = validate_lat_lon(lat, lon)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    try:
        pack = get_weather_pack(lat_f, lon_f, lang)
    except Exception as exc:
        logger.warning("Weather speech failed for (%s, %s): %s", lat_f, lon_f, exc)
        raise HTTPException(
            status_code=502,
            detail="Weather data is unavailable right now. Please try again later.",
        )
    try:
        import speech

        audio = speech.get_tts().synthesize(build_spoken_summary(pack, lang), lang)
    except Exception as exc:
        logger.error("Weather TTS failed: %s", exc, exc_info=True)
        raise HTTPException(status_code=502, detail="Spoken weather is unavailable right now.")
    return Response(content=audio, media_type="audio/mpeg")


@app.get("/msp")
def msp_endpoint(lang: str = "hi"):
    """
    MSP reference crops with names for ALL five languages per crop, plus
    localized season names and unit strings. `?lang` is still accepted and
    validated (400 on unsupported values) for backward compatibility, but
    the frontend picks strings by its current language so switching is
    instant — including from the cached offline response.
    Variant qualifiers like "(Medium Staple)" have no localized variants,
    so only base names are returned (never English inside localized names).
    """
    if lang not in VALID_LANGS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid language '{lang}'. Must be one of: {', '.join(sorted(VALID_LANGS))}",
        )
    from context import get_msp_data

    msp = get_msp_data()
    crops = []
    for crop in msp.get("crops", []):
        crops.append({
            "names": {
                "en": crop.get("crop_name_en", crop.get("crop_name", "")),
                "hi": crop.get("crop_name_hi", ""),
                "te": crop.get("crop_name_te", ""),
                "kn": crop.get("crop_name_kn", ""),
                "ta": crop.get("crop_name_ta", ""),
            },
            "price_inr_per_quintal": crop.get("msp_inr_per_quintal"),
            "season": crop.get("season", ""),
            "marketing_season": crop.get("marketing_season", ""),
        })
    return {
        "crops": crops,
        "seasons": msp.get("seasons", {}),
        "units": msp.get("units", {}),
        "note": msp.get("_note", ""),
        "data_as_of": msp.get("data_as_of"),
    }


def validate_history(history_str) -> list:
    """
    Parse and sanitize the client-supplied conversation history.

    Returns a list of {"role": "user"/"assistant", "text": str} dicts.
    Invalid input NEVER raises: malformed JSON or a non-list is ignored
    entirely (warning logged); over-long lists keep the most recent 6;
    entries with bad roles/shapes are dropped; each text is truncated to
    500 chars.
    """
    if not history_str:
        return []
    try:
        data = json.loads(history_str)
    except (json.JSONDecodeError, TypeError) as exc:
        logger.warning("Ignoring invalid history JSON: %s", exc)
        return []
    if not isinstance(data, list):
        logger.warning("Ignoring history: expected a JSON list, got %s", type(data).__name__)
        return []
    if len(data) > MAX_HISTORY_ENTRIES:
        logger.warning(
            "History has %d entries, keeping the most recent %d",
            len(data),
            MAX_HISTORY_ENTRIES,
        )
        data = data[-MAX_HISTORY_ENTRIES:]
    clean = []
    for entry in data:
        if not isinstance(entry, dict):
            logger.warning("Ignoring non-object history entry: %r", entry)
            continue
        role = entry.get("role")
        text = entry.get("text")
        if role not in VALID_HISTORY_ROLES or not isinstance(text, str):
            logger.warning("Ignoring history entry with bad role/text: %r", entry)
            continue
        clean.append({"role": role, "text": text[:MAX_HISTORY_TEXT_CHARS]})
    return clean


def _b64(text: str) -> str:
    # CRITICAL: HTTP headers only support Latin-1. Telugu/Hindi/Kannada/Tamil
    # text is NOT Latin-1 safe. We base64-encode the UTF-8 bytes before
    # setting them as header values (legacy /ask only; /v2 returns JSON).
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


@dataclass
class Turn:
    """What the assistant says back for one question."""

    transcript: str
    spoken: str
    turn_type: str  # "answer" | "clarify"
    clarify_reason: str | None = None  # low_confidence | ambiguous | out_of_domain
    record_history: bool = True
    # True for server-authored fixed messages, whose audio is cached.
    static: bool = False


def _synthesize(text: str, lang: str, static: bool) -> bytes:
    """Blocking TTS through the configured provider (runs off the loop)."""
    import speech

    if static:
        return speech.synthesize_static(text, lang)
    return speech.get_tts().synthesize(text, lang)


async def _respond(turn: Turn, lang: str):
    """Legacy /ask response: MP3 body with base64 text headers.

    X-Record-History: 0 tells the client to keep this turn (e.g. the give-up
    message after unreliable audio) out of the conversation it sends back.
    """
    try:
        audio = await run_in_threadpool(_synthesize, turn.spoken, lang, turn.static)
    except Exception as exc:
        logger.error("TTS failed: %s", exc, exc_info=True)
        _fail(502, "tts_failed", "Text-to-speech failed.")

    headers = {
        "X-Transcript": _b64(turn.transcript),
        "X-Answer": _b64(turn.spoken),
        "X-Turn-Type": turn.turn_type,
    }
    if turn.turn_type == "clarify" and turn.clarify_reason:
        headers["X-Clarify-Reason"] = turn.clarify_reason
    headers["X-Record-History"] = "1" if turn.record_history else "0"
    return Response(content=audio, media_type="audio/mpeg", headers=headers)


# Used when building the weather/MSP context itself crashes (e.g. a broken
# msp_data.json). The answer can still go ahead without context.
_CONTEXT_FALLBACK = (
    "WEATHER: UNAVAILABLE\n"
    "  Do NOT guess or invent weather numbers.\n\n"
    "MSP DATA: UNAVAILABLE\n"
    "  Do NOT quote any MSP figures; ask the farmer to check at the local mandi."
)


async def _llm_answer(**kwargs):
    """Call llm.ask off the event loop; map any failure to llm_failed."""
    try:
        from llm import ask as llm_ask

        return await run_in_threadpool(llm_ask, **kwargs)
    except Exception as exc:
        logger.error("LLM failed: %s", exc, exc_info=True)
        _fail(502, "llm_failed", "AI answer generation failed.")


@dataclass
class _AskInputs:
    lang: str
    clarify_count: int
    conversation: list
    lat: float | None
    lon: float | None
    farm_block: str


def _parse_inputs(lang, clarify_count, history, lat, lon, farm_profile) -> _AskInputs:
    """Validate the form fields shared by /ask and /v2/ask."""
    if lang not in VALID_LANGS:
        _fail(400, "invalid_lang",
              f"Invalid language '{lang}'. Must be one of: {', '.join(sorted(VALID_LANGS))}")
    try:
        clarify_count = int(clarify_count)
    except (TypeError, ValueError):
        clarify_count = 0
    clarify_count = max(0, min(5, clarify_count))

    # Invalid history / location / profile fields are IGNORED, never 500.
    from farm import farm_context_block, parse_optional_coord, sanitize_farm_profile

    return _AskInputs(
        lang=lang,
        clarify_count=clarify_count,
        conversation=validate_history(history),
        lat=parse_optional_coord(lat, "lat", -90.0, 90.0),
        lon=parse_optional_coord(lon, "lon", -180.0, 180.0),
        farm_block=farm_context_block(sanitize_farm_profile(farm_profile)),
    )


async def _read_audio(audio: UploadFile) -> bytes:
    audio_bytes = await audio.read()
    if not audio_bytes:
        _fail(400, "audio_empty", "Audio file is empty.")
    if len(audio_bytes) > MAX_AUDIO_SIZE:
        _fail(413, "audio_too_large", "Recording is too large. Please ask a shorter question.")
    return audio_bytes


async def _run_turn(inp: _AskInputs, audio_bytes: bytes | None = None,
                    question: str | None = None) -> Turn:
    """STT (unless the question was typed) -> reliability gate -> LLM -> Turn."""
    from context import build_context_string

    if question is not None:
        transcript = question
        try:
            context_block = await run_in_threadpool(
                build_context_string, lat=inp.lat, lon=inp.lon)
        except Exception as exc:
            logger.error("Context build failed: %s", exc, exc_info=True)
            context_block = _CONTEXT_FALLBACK
        logger.info("Typed question received (%s, %d chars)", inp.lang, len(transcript))
    else:
        import speech

        # Speech-to-text and the weather/MSP context run in parallel. Context
        # is cheap (cached weather + local JSON); if the transcript turns out
        # unreliable it is simply unused.
        stt_out, context_block = await asyncio.gather(
            run_in_threadpool(lambda: speech.get_stt().transcribe(audio_bytes, inp.lang)),
            run_in_threadpool(build_context_string, lat=inp.lat, lon=inp.lon),
            return_exceptions=True,
        )
        if isinstance(stt_out, Exception):
            logger.error("STT failed: %s", stt_out, exc_info=stt_out)
            _fail(502, "stt_failed", "Speech-to-text failed.")
        if isinstance(context_block, Exception):
            logger.error("Context build failed: %s", context_block, exc_info=context_block)
            context_block = _CONTEXT_FALLBACK

        transcript = stt_out.text or ""
        # Length only: transcripts are the farmer's own words, keep them out of logs.
        logger.info("Transcript received (%s, %d chars)", inp.lang, len(transcript))

        # Reliability gate: unreliable transcripts NEVER reach the LLM.
        from confidence import assess_transcription

        assessment = assess_transcription(stt_out)
        if not assessment.reliable:
            from clarify_messages import get_give_up_message, get_repeat_message

            logger.info("Unreliable transcript (reason=%s, clarify_count=%d)",
                        assessment.reason, inp.clarify_count)
            if inp.clarify_count < MAX_CLARIFY_TURNS:
                return Turn(transcript, get_repeat_message(inp.lang, inp.clarify_count),
                            "clarify", "low_confidence", static=True)
            # Limit reached: final polite message, kept out of history.
            return Turn(transcript, get_give_up_message(inp.lang), "answer",
                        record_history=False, static=True)

    llm_args = dict(question=transcript, lang=inp.lang, context_block=context_block,
                    history=inp.conversation, farm_block=inp.farm_block)
    result = await _llm_answer(**llm_args)
    logger.info("LLM intent=%s (%s, %d chars)", result.intent, inp.lang, len(result.reply))

    if result.intent in ("ambiguous", "out_of_domain"):
        if inp.clarify_count < MAX_CLARIFY_TURNS:
            return Turn(transcript, result.reply, "clarify", result.intent)
        if result.intent == "ambiguous":
            # Limit reached: one best-effort answer that states its assumption.
            best = await _llm_answer(**llm_args, best_effort=True)
            return Turn(transcript, best.reply, "answer")
    # in_domain, out_of_domain at the limit, or (defensively) anything else.
    return Turn(transcript, result.reply, "answer")


@app.post("/ask")
@limiter.limit(RATE_LIMIT_ASK)
async def ask_endpoint(
    request: Request,
    audio: UploadFile = File(...),
    lang: str = Form(...),
    # Accepted for backward compatibility with older clients; unused.
    pincode: str | None = Form(None),
    history: str | None = Form(None),
    clarify_count: int = Form(0),
    lat: str | None = Form(None),
    lon: str | None = Form(None),
    farm_profile: str | None = Form(None),
):
    """Legacy endpoint: one MP3 response with base64 text headers."""
    inp = _parse_inputs(lang, clarify_count, history, lat, lon, farm_profile)
    turn = await _run_turn(inp, audio_bytes=await _read_audio(audio))
    return await _respond(turn, inp.lang)


# --- Text-first v2 -----------------------------------------------------------

class AudioStore:
    """Short-lived, size-capped map of audio id -> pending speech job.

    In memory, so it assumes one server process (Render's single instance).
    Ids are random and unguessable; entries expire after ttl_seconds.
    """

    def __init__(self, ttl_seconds: float = 600, max_items: int = 200,
                 clock=time.monotonic):
        self._ttl = ttl_seconds
        self._max = max_items
        self._clock = clock
        self._items: OrderedDict = OrderedDict()
        self._lock = threading.Lock()

    def _purge(self):
        cutoff = self._clock() - self._ttl
        while self._items:
            created, _ = next(iter(self._items.values()))
            if created >= cutoff:
                break
            self._items.popitem(last=False)

    def put(self, value) -> str:
        audio_id = secrets.token_urlsafe(16)
        with self._lock:
            self._purge()
            while len(self._items) >= self._max:
                self._items.popitem(last=False)
            self._items[audio_id] = (self._clock(), value)
        return audio_id

    def get(self, audio_id: str):
        with self._lock:
            self._purge()
            entry = self._items.get(audio_id)
        return entry[1] if entry else None

    def clear(self):
        with self._lock:
            self._items.clear()

    def __len__(self):
        return len(self._items)


audio_store = AudioStore()
# Speech jobs run here so they outlive the /v2/ask request that started them.
_tts_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="tts")
TTS_WAIT_SECONDS = 60


@app.post("/v2/ask")
@limiter.limit(RATE_LIMIT_ASK)
async def ask_v2_endpoint(
    request: Request,
    lang: str = Form(...),
    audio: UploadFile | None = File(None),
    question: str | None = Form(None),
    history: str | None = Form(None),
    clarify_count: int = Form(0),
    lat: str | None = Form(None),
    lon: str | None = Form(None),
    farm_profile: str | None = Form(None),
):
    """Answer text first (JSON); the speech follows at audio_url."""
    inp = _parse_inputs(lang, clarify_count, history, lat, lon, farm_profile)

    typed = (question or "").strip()
    if typed:
        if len(typed) > MAX_QUESTION_CHARS:
            _fail(400, "question_too_long", "Question is too long.")
        turn = await _run_turn(inp, question=typed)
    elif audio is not None:
        turn = await _run_turn(inp, audio_bytes=await _read_audio(audio))
    else:
        _fail(400, "question_missing", "Send a recording or a typed question.")

    job = _tts_executor.submit(_synthesize, turn.spoken, inp.lang, turn.static)
    audio_id = audio_store.put(job)
    return {
        "transcript": turn.transcript,
        "answer": turn.spoken,
        "turn_type": turn.turn_type,
        "clarify_reason": turn.clarify_reason if turn.turn_type == "clarify" else None,
        "record_history": turn.record_history,
        "audio_url": f"/v2/audio/{audio_id}",
    }


@app.get("/v2/audio/{audio_id}")
async def audio_v2_endpoint(audio_id: str):
    """The MP3 for a /v2/ask answer. Waits for the speech job if needed."""
    job = audio_store.get(audio_id)
    if job is None:
        _fail(404, "audio_not_found", "This answer's audio has expired.")
    try:
        audio = await asyncio.wait_for(asyncio.wrap_future(job), timeout=TTS_WAIT_SECONDS)
    except Exception as exc:
        logger.error("TTS failed: %s", exc, exc_info=True)
        _fail(502, "tts_failed", "Text-to-speech failed.")
    return Response(content=audio, media_type="audio/mpeg",
                    headers={"Cache-Control": "private, max-age=600"})
