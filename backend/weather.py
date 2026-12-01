"""
7-day weather pack + rule-based farming tip for the Weather screen.

Uses Open-Meteo's forecast API (https://api.open-meteo.com/v1/forecast,
verified against the current docs):
  latitude, longitude (required floats)
  current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m
  daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,
        precipitation_probability_max,wind_speed_10m_max
  timezone=auto (REQUIRED when daily variables are requested)
  forecast_days=7 (default is already 7)

The farming tip is a PURE rule-based function over the fetched numbers with
named threshold constants. It NEVER calls the LLM — output comes from static
localized templates below. Thresholds mirror common agronomy guidance, kept
deliberately conservative.
"""

import logging
import time

import requests

logger = logging.getLogger(__name__)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

DEFAULT_LAT = 12.97
DEFAULT_LON = 77.59

# --- In-memory cache (10 minutes, keyed by lat/lon rounded to 2 decimals) ---
CACHE_TTL_SECONDS = 600
_cache: dict = {}


def _cache_key(lat: float, lon: float) -> tuple:
    return (round(lat, 2), round(lon, 2))


# --- Farming-tip thresholds (named constants, unit-tested) ---
RAIN_PROB_HIGH_PCT = 60.0  # >= this rain probability: delay spraying/irrigation
WIND_HIGH_KMH = 30.0  # >= this wind: avoid spraying (drift + crop damage)
TEMP_HEAT_C = 40.0  # >= this temperature: heat warning

TIP_RAIN = "rain_delay"
TIP_WIND = "wind_hold"
TIP_HEAT = "heat_warning"
TIP_NEUTRAL = "neutral"

TIP_TEXTS = {
    "rain_delay": {
        "hi": "भारी बारिश की संभावना है। दवाई का छिड़काव और सिंचाई अभी रोक दें।",
        "te": "భారీ వర్షం వచ్చే అవకాశం ఉంది. మందు పిచికారీ మరియు నీటి పారుదల ఇప్పుడు ఆపండి.",
        "kn": "ಭಾರೀ ಮಳೆಯ ಸಾಧ್ಯತೆ ಇದೆ. ಔಷಧ ಸಿಂಪಡಣೆ ಮತ್ತು ನೀರಾವರಿಯನ್ನು ಈಗ ನಿಲ್ಲಿಸಿ.",
        "ta": "கனமழை பெய்ய வாய்ப்புள்ளது. மருந்து தெளிப்பதையும் நீர்ப்பாசனத்தையும் இப்போது நிறுத்துங்கள்.",
        "en": "Heavy rain is likely. Stop spraying and watering for now.",
    },
    "wind_hold": {
        "hi": "तेज हवा चल रही है। दवाई का छिड़काव न करें, दवा उड़ जाएगी।",
        "te": "గాలి బలంగా వీస్తోంది. మందు పిచికారీ చేయవద్దు, మందు ఎగిరిపోతుంది.",
        "kn": "ಗಾಳಿ ಜೋರಾಗಿ ಬೀಸುತ್ತಿದೆ. ಔಷಧ ಸಿಂಪಡಣೆ ಮಾಡಬೇಡಿ, ಔಷಧ ಹಾರಿಹೋಗುತ್ತದೆ.",
        "ta": "பலத்த காற்று வீசுகிறது. மருந்து தெளிக்க வேண்டாம், மருந்து பறந்துவிடும்.",
        "en": "Strong wind now. Do not spray, the spray will blow away.",
    },
    "heat_warning": {
        "hi": "बहुत तेज गर्मी है। दोपहर में खेत का काम न करें और फसल को पानी दें।",
        "te": "ఎండ తీవ్రంగా ఉంది. మధ్యాహ్నం పొలం పని చేయవద్దు, పంటకు నీరు పెట్టండి.",
        "kn": "ತೀವ್ರ ಬಿಸಿಲಿದೆ. ಮಧ್ಯಾಹ್ನ ಹೊಲದ ಕೆಲಸ ಮಾಡಬೇಡಿ, ಬೆಳೆಗೆ ನೀರು ಕೊಡಿ.",
        "ta": "கடும் வெயில் உள்ளது. மதிய நேரத்தில் வயல் வேலை செய்ய வேண்டாம், பயிருக்கு தண்ணீர் கொடுங்கள்.",
        "en": "Very hot today. Avoid field work at noon and give water to crops.",
    },
    "neutral": {
        "hi": "मौसम खेती के काम के लिए ठीक है।",
        "te": "వాతావరణం వ్యవసాయ పనులకు అనుకూలంగా ఉంది.",
        "kn": "ಹವಾಮಾನ ಕೃಷಿ ಕೆಲಸಗಳಿಗೆ ಅನುಕೂಲವಾಗಿದೆ.",
        "ta": "வானிலை விவசாய வேலைகளுக்கு ஏற்றதாக உள்ளது.",
        "en": "Weather is fine for farm work.",
    },
}

# --- WMO weather_code -> icon kind (pure mapping, unit-tested) ---
# Codes verified against Open-Meteo's WMO interpretation table.
KIND_CLEAR = "clear"
KIND_PARTLY_CLOUDY = "partly_cloudy"
KIND_CLOUDY = "cloudy"
KIND_FOG = "fog"
KIND_DRIZZLE = "drizzle"
KIND_RAIN = "rain"
KIND_SNOW = "snow"
KIND_THUNDERSTORM = "thunderstorm"

_WMO_KIND = {}
for _c in (0, 1):
    _WMO_KIND[_c] = KIND_CLEAR
_WMO_KIND[2] = KIND_PARTLY_CLOUDY
_WMO_KIND[3] = KIND_CLOUDY
for _c in (45, 48):
    _WMO_KIND[_c] = KIND_FOG
for _c in (51, 53, 55, 56, 57):
    _WMO_KIND[_c] = KIND_DRIZZLE
for _c in (61, 63, 65, 66, 67, 80, 81, 82):
    _WMO_KIND[_c] = KIND_RAIN
for _c in (71, 73, 75, 77, 85, 86):
    _WMO_KIND[_c] = KIND_SNOW
for _c in (95, 96, 97, 99):
    _WMO_KIND[_c] = KIND_THUNDERSTORM


def wmo_kind(code) -> str:
    """Map a WMO weather code to an icon kind. Unknown codes -> cloudy."""
    try:
        return _WMO_KIND.get(int(code), KIND_CLOUDY)
    except (TypeError, ValueError):
        return KIND_CLOUDY


KIND_LABELS = {
    KIND_CLEAR: {
        "hi": "साफ आसमान", "te": "స్వచ్ఛమైన ఆకాశం",
        "kn": "ಸ್ವಚ್ಛ ಆಕಾಶ", "ta": "தெளிவான வானம்",
        "en": "Clear sky",
    },
    KIND_PARTLY_CLOUDY: {
        "hi": "हल्के बादल", "te": "తేలికపాటి మేఘాలు",
        "kn": "ಸ್ವಲ್ಪ ಮೋಡ", "ta": "லேசான மேகம்",
        "en": "Partly cloudy",
    },
    KIND_CLOUDY: {
        "hi": "बादल छाए हैं", "te": "మేఘావృతం",
        "kn": "ಮೋಡ ಕವಿದಿದೆ", "ta": "மேகமூட்டம்",
        "en": "Cloudy",
    },
    KIND_FOG: {
        "hi": "कोहरा", "te": "పొగమంచు",
        "kn": "ಮಂಜು", "ta": "மூடுபனி",
        "en": "Fog",
    },
    KIND_DRIZZLE: {
        "hi": "बूंदाबांदी", "te": "తుంపర",
        "kn": "ತುಂತುರು ಮಳೆ", "ta": "சாரல் மழை",
        "en": "Drizzle",
    },
    KIND_RAIN: {
        "hi": "बारिश", "te": "వర్షం",
        "kn": "ಮಳೆ", "ta": "மழை",
        "en": "Rain",
    },
    KIND_SNOW: {
        "hi": "बर्फबारी", "te": "మంచు",
        "kn": "ಹಿಮಪಾತ", "ta": "பனிப்பொழிவு",
        "en": "Snow",
    },
    KIND_THUNDERSTORM: {
        "hi": "आंधी-तूफान", "te": "ఉరుములతో కూడిన తుఫాను",
        "kn": "ಗುಡುಗು ಸಹಿತ ಮಳೆ", "ta": "இடியுடன் மழை",
        "en": "Thunderstorm",
    },
}


def wmo_label(code, lang: str) -> str:
    """Localized short label for a WMO code (static templates, no LLM)."""
    kind = wmo_kind(code)
    labels = KIND_LABELS[kind]
    return labels.get(lang, labels["hi"])


def validate_lat_lon(lat, lon) -> tuple:
    """
    Validate coordinates. Returns (lat, lon) as floats.
    Raises ValueError on anything out of range or non-numeric.
    """
    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except (TypeError, ValueError):
        raise ValueError(f"Invalid coordinates: lat={lat!r} lon={lon!r}")
    if not (-90.0 <= lat_f <= 90.0):
        raise ValueError(f"Latitude out of range [-90, 90]: {lat_f}")
    if not (-180.0 <= lon_f <= 180.0):
        raise ValueError(f"Longitude out of range [-180, 180]: {lon_f}")
    return (lat_f, lon_f)


def fetch_forecast(lat: float, lon: float) -> dict:
    """Fetch current + 7-day forecast from Open-Meteo. Raises on failure."""
    resp = requests.get(
        FORECAST_URL,
        params={
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max",
            "timezone": "auto",
            "forecast_days": 7,
        },
        timeout=10,
    )
    resp.raise_for_status()
    return resp.json()


def _num(value, default=0.0) -> float:
    try:
        if value is None:
            return default
        return float(value)
    except (TypeError, ValueError):
        return default


def build_tip(current: dict, today: dict, lang: str) -> dict:
    """
    PURE rule-based farming tip. Priority: rain > wind > heat > neutral.
    Returns {"code": ..., "text": ...} with text from static templates.
    """
    rain_prob = _num(today.get("precip_prob_max"))
    wind = _num(current.get("wind"))
    temp = _num(current.get("temperature"))

    if rain_prob >= RAIN_PROB_HIGH_PCT:
        code = TIP_RAIN
    elif wind >= WIND_HIGH_KMH:
        code = TIP_WIND
    elif temp >= TEMP_HEAT_C:
        code = TIP_HEAT
    else:
        code = TIP_NEUTRAL

    texts = TIP_TEXTS[code]
    return {"code": code, "text": texts.get(lang, texts["hi"])}


def _pack_current(raw_current: dict, lang: str) -> dict:
    code = raw_current.get("weather_code", 3)
    return {
        "temperature": _num(raw_current.get("temperature_2m")),
        "humidity": _num(raw_current.get("relative_humidity_2m")),
        "precipitation": _num(raw_current.get("precipitation")),
        "wind": _num(raw_current.get("wind_speed_10m")),
        "weather_code": code,
        "kind": wmo_kind(code),
        "label": wmo_label(code, lang),
    }


def _pack_daily(raw_daily: dict, lang: str) -> list:
    out = []
    times = raw_daily.get("time", []) or []
    codes = raw_daily.get("weather_code", []) or []
    tmax = raw_daily.get("temperature_2m_max", []) or []
    tmin = raw_daily.get("temperature_2m_min", []) or []
    psum = raw_daily.get("precipitation_sum", []) or []
    pprob = raw_daily.get("precipitation_probability_max", []) or []
    wmax = raw_daily.get("wind_speed_10m_max", []) or []
    for i in range(min(7, len(times))):
        code = codes[i] if i < len(codes) else 3
        out.append({
            "date": times[i],
            "tmax": _num(tmax[i] if i < len(tmax) else None),
            "tmin": _num(tmin[i] if i < len(tmin) else None),
            "precip_sum": _num(psum[i] if i < len(psum) else None),
            "precip_prob_max": _num(pprob[i] if i < len(pprob) else None),
            "wind_max": _num(wmax[i] if i < len(wmax) else None),
            "weather_code": code,
            "kind": wmo_kind(code),
            "label": wmo_label(code, lang),
        })
    return out


def get_weather_pack(lat: float, lon: float, lang: str) -> dict:
    """
    Cached weather pack: current + 7 daily + tip. Raises on upstream failure
    (callers fail soft). lang only affects labels/tip, not the cache key.
    """
    key = _cache_key(lat, lon)
    now = time.time()
    hit = _cache.get(key)
    if hit and (now - hit[0]) < CACHE_TTL_SECONDS:
        raw = hit[1]
    else:
        raw = fetch_forecast(lat, lon)
        _cache[key] = (now, raw)
        # Bound cache size (cheap LRU-ish: drop oldest on overflow).
        if len(_cache) > 200:
            oldest = min(_cache.items(), key=lambda kv: kv[1][0])[0]
            del _cache[oldest]

    current = _pack_current(raw.get("current", {}), lang)
    daily = _pack_daily(raw.get("daily", {}), lang)
    today = daily[0] if daily else {}
    tip = build_tip(current, today, lang)
    return {
        "lat": lat,
        "lon": lon,
        "current": current,
        "daily": daily,
        "tip": tip,
        "updated_at": int(now),
        # Local observation time straight from Open-Meteo (current.time),
        # e.g. "2026-10-11T14:30". The frontend displays HH:MM from this
        # string directly — no timezone conversion. May be None if upstream
        # omits it.
        "observed_at": raw.get("current", {}).get("time"),
    }


def clear_cache() -> None:
    """Test helper: empty the in-memory forecast cache."""
    _cache.clear()


SPOKEN_TEMPLATES = {
    "hi": "आज का मौसम। तापमान {temp} डिग्री। {label}। हवा {wind} किलोमीटर प्रति घंटा। {tip}",
    "te": "ఈరోజు వాతావరణం. ఉష్ణోగ్రత {temp} డిగ్రీలు. {label}. గాలి గంటకు {wind} కిలోమీటర్లు. {tip}",
    "kn": "ಇಂದಿನ ಹವಾಮಾನ. ತಾಪಮಾನ {temp} ಡಿಗ್ರಿ. {label}. ಗಾಳಿ ಗಂಟೆಗೆ {wind} ಕಿಲೋಮೀಟರ್. {tip}",
    "ta": "இன்றைய வானிலை. வெப்பநிலை {temp} டிகிரி. {label}. காற்று மணிக்கு {wind} கிலோமீட்டர். {tip}",
    "en": "Today's weather. Temperature {temp} degrees. {label}. Wind {wind} kilometres per hour. {tip}",
}


def build_spoken_summary(pack: dict, lang: str) -> str:
    """
    Spoken weather summary from pack data + static template. No LLM, and
    NEVER speaks arbitrary client text — only server-fetched numbers.
    """
    tmpl = SPOKEN_TEMPLATES.get(lang, SPOKEN_TEMPLATES["hi"])
    cur = pack.get("current", {})
    tip = pack.get("tip", {})
    return tmpl.format(
        temp=round(_num(cur.get("temperature")), 1),
        label=pack.get("current", {}).get("label", ""),
        wind=round(_num(cur.get("wind")), 1),
        tip=tip.get("text", ""),
    )
