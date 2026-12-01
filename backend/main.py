"""
FastAPI backend for Kisaan Saathi voice assistant.

POST /ask flow:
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

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="Kisaan Saathi API", version="1.1.0")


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


def _fail(status: int, code: str, message: str):
    """Raise an HTTPException with a stable error code (see module doc)."""
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


@app.middleware("http")
async def _limit_ask_body(request: Request, call_next):
    if request.method == "POST" and request.url.path == "/ask":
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
        from tts import synthesize

        audio_buffer = synthesize(text=build_spoken_summary(pack, lang), lang=lang)
    except Exception as exc:
        logger.error("Weather TTS failed: %s", exc, exc_info=True)
        raise HTTPException(status_code=502, detail="Spoken weather is unavailable right now.")
    return StreamingResponse(audio_buffer, media_type="audio/mpeg")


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
    # setting them as header values.
    #
    # The frontend (TranscriptView.jsx) decodes via atob() -> Uint8Array ->
    # TextDecoder("utf-8"). Both sides MUST use base64 — do NOT switch to
    # urllib.parse.quote or any other encoding without updating the frontend
    # to match, or transcripts will render as garbage.
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


async def _respond(transcript_text: str, spoken_text: str, lang: str,
                   turn_type: str, clarify_reason: str | None = None,
                   record_history: bool = True):
    """Synthesize spoken_text (off the event loop) and build the response.

    record_history=False sets X-Record-History: 0 so the client keeps this
    turn (e.g. the give-up message after unreliable audio) out of the
    follow-up conversation it sends back with the next question.
    """
    try:
        from tts import synthesize

        audio_buffer = await run_in_threadpool(synthesize, text=spoken_text, lang=lang)
    except Exception as exc:
        logger.error("TTS failed: %s", exc, exc_info=True)
        _fail(502, "tts_failed", "Text-to-speech failed.")

    headers = {
        "X-Transcript": _b64(transcript_text),
        "X-Answer": _b64(spoken_text),
        "X-Turn-Type": turn_type,
    }
    if turn_type == "clarify" and clarify_reason:
        headers["X-Clarify-Reason"] = clarify_reason
    headers["X-Record-History"] = "1" if record_history else "0"

    return StreamingResponse(
        audio_buffer,
        media_type="audio/mpeg",
        headers=headers,
    )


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
    # --- Validate language ---
    if lang not in VALID_LANGS:
        _fail(400, "invalid_lang",
              f"Invalid language '{lang}'. Must be one of: {', '.join(sorted(VALID_LANGS))}")

    # --- Clamp clarify_count into 0..5 ---
    try:
        clarify_count = int(clarify_count)
    except (TypeError, ValueError):
        clarify_count = 0
    clarify_count = max(0, min(5, clarify_count))

    # --- Validate history (never 500s on bad history) ---
    conversation = validate_history(history)

    # --- Optional farm location + profile (invalid fields are IGNORED) ---
    from farm import farm_context_block, parse_optional_coord, sanitize_farm_profile

    farm_lat = parse_optional_coord(lat, "lat", -90.0, 90.0)
    farm_lon = parse_optional_coord(lon, "lon", -180.0, 180.0)
    profile = sanitize_farm_profile(farm_profile)
    farm_block = farm_context_block(profile)

    # --- Read and validate audio ---
    audio_bytes = await audio.read()

    if not audio_bytes:
        _fail(400, "audio_empty", "Audio file is empty.")

    if len(audio_bytes) > MAX_AUDIO_SIZE:
        _fail(413, "audio_too_large", "Recording is too large. Please ask a shorter question.")

    # --- Steps 1 + 3 in parallel: speech-to-text and weather/MSP context ---
    # Context is cheap (cached weather + local JSON), so fetching it while
    # Whisper runs removes it from the critical path. If the transcript turns
    # out unreliable the context is simply unused.
    from context import build_context_string
    from stt import transcribe

    stt_out, context_block = await asyncio.gather(
        run_in_threadpool(transcribe, audio_bytes, lang=lang),
        run_in_threadpool(build_context_string, lat=farm_lat, lon=farm_lon),
        return_exceptions=True,
    )
    if isinstance(stt_out, Exception):
        logger.error("STT failed: %s", stt_out, exc_info=stt_out)
        _fail(502, "stt_failed", "Speech-to-text failed.")
    if isinstance(context_block, Exception):
        logger.error("Context build failed: %s", context_block, exc_info=context_block)
        context_block = _CONTEXT_FALLBACK

    result = stt_out
    transcript = result.text or ""
    # Length only: transcripts are the farmer's own words, keep them out of logs.
    logger.info("Transcript received (%s, %d chars)", lang, len(transcript))

    # --- Step 2: Reliability gate — unreliable transcripts NEVER reach the LLM ---
    from confidence import assess_transcription

    assessment = assess_transcription(result)

    if not assessment.reliable:
        from clarify_messages import get_give_up_message, get_repeat_message

        logger.info(
            "Unreliable transcript (reason=%s, clarify_count=%d)",
            assessment.reason,
            clarify_count,
        )
        if clarify_count < MAX_CLARIFY_TURNS:
            repeat_text = get_repeat_message(lang, clarify_count)
            return await _respond(
                transcript, repeat_text, lang,
                turn_type="clarify", clarify_reason="low_confidence",
            )
        # Limit reached: final polite message, no more questions.
        give_up_text = get_give_up_message(lang)
        return await _respond(transcript, give_up_text, lang, turn_type="answer",
                              record_history=False)

    # --- Step 4: Get LLM intent + reply ---
    llm_result = await _llm_answer(
        question=transcript,
        lang=lang,
        context_block=context_block,
        history=conversation,
        farm_block=farm_block,
    )

    logger.info("LLM intent=%s (%s, %d chars)", llm_result.intent, lang, len(llm_result.reply))

    # --- Step 5: Map intent -> turn type ---
    if llm_result.intent == "in_domain":
        return await _respond(transcript, llm_result.reply, lang, turn_type="answer")

    if llm_result.intent in ("ambiguous", "out_of_domain"):
        if clarify_count < MAX_CLARIFY_TURNS:
            return await _respond(
                transcript, llm_result.reply, lang,
                turn_type="clarify", clarify_reason=llm_result.intent,
            )
        # Limit reached.
        if llm_result.intent == "ambiguous":
            # One best-effort attempt: answer generally, stating assumptions.
            best = await _llm_answer(
                question=transcript,
                lang=lang,
                context_block=context_block,
                history=conversation,
                best_effort=True,
                farm_block=farm_block,
            )
            return await _respond(transcript, best.reply, lang, turn_type="answer")
        # out_of_domain at the limit: return the redirect as a final answer.
        return await _respond(transcript, llm_result.reply, lang, turn_type="answer")

    # Defensive: unknown intent (should not happen — llm.py normalizes).
    logger.warning("Unknown LLM intent %r, returning reply as answer", llm_result.intent)
    return await _respond(transcript, llm_result.reply, lang, turn_type="answer")
