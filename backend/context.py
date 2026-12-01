"""
Context builder for the Gemini system prompt: live weather (current + 7-day
forecast, via weather.get_weather_pack, which is cached and shared with the
Weather screen) + bundled MSP data from msp_data.json.

Weather fails SOFT: when it is unavailable or the farmer has not shared a
location, the block tells the model so and forbids inventing numbers. This is
the ONE place a soft fallback is appropriate, unlike STT/LLM/TTS which must
raise on failure. Upstream error text never goes into the prompt.

There is deliberately NO default location: answering a farmer in Telangana
with Bengaluru weather would be worse than saying weather is not available.
"""

import json
import logging
import os

logger = logging.getLogger(__name__)

_MSP_DATA_PATH = os.path.join(os.path.dirname(__file__), "msp_data.json")


def get_msp_data() -> dict:
    """Load and return the bundled MSP data from msp_data.json."""
    with open(_MSP_DATA_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def _weather_section(lat: float | None, lon: float | None) -> str:
    if lat is None or lon is None:
        return (
            "WEATHER: LOCATION NOT SET\n"
            "  The farmer has not shared their location, so no local weather "
            "is available. Do NOT guess or invent weather numbers. If they ask "
            "about weather, tell them to set their location on the app's "
            "Weather screen."
        )

    from weather import get_weather_pack

    try:
        # English labels: this text is for the model, not shown to the farmer.
        pack = get_weather_pack(lat, lon, "en")
    except Exception as exc:
        logger.warning("Weather for context unavailable (%s, %s): %s", lat, lon, exc)
        return (
            "WEATHER: UNAVAILABLE\n"
            "  Do NOT guess or invent weather numbers. Tell the farmer "
            "weather data could not be fetched right now."
        )

    cur = pack.get("current", {})
    lines = [
        f"WEATHER (farmer's location, observed {pack.get('observed_at') or 'now'}):",
        f"  Now: {cur.get('temperature')}°C, {cur.get('label', '')}, "
        f"humidity {cur.get('humidity')}%, rain {cur.get('precipitation')} mm, "
        f"wind {cur.get('wind')} km/h",
        "  Forecast (date: condition, max/min °C, rain chance, rain mm, max wind km/h):",
    ]
    for day in pack.get("daily", []):
        lines.append(
            f"    {day.get('date')}: {day.get('label', '')}, "
            f"{day.get('tmax')}/{day.get('tmin')}°C, "
            f"{round(day.get('precip_prob_max', 0))}% rain chance, "
            f"{day.get('precip_sum')} mm, {day.get('wind_max')} km/h"
        )
    return "\n".join(lines)


def _msp_section() -> str:
    msp = get_msp_data()
    as_of = msp.get("data_as_of") or "unknown date"
    lines = [
        f"MSP DATA (official Minimum Support Prices, as of {as_of} — NOT live mandi rates):",
        "  Remind the farmer to verify prices at their local mandi before selling.",
    ]
    for crop in msp.get("crops", []):
        season = crop.get("season", "")
        marketing = crop.get("marketing_season")
        season_text = f"{season}, {marketing}" if marketing else season
        lines.append(
            f"  {crop['crop_name']} "
            f"(हिं: {crop['crop_name_hi']}, "
            f"తె: {crop['crop_name_te']}, "
            f"ಕ: {crop['crop_name_kn']}, "
            f"த: {crop['crop_name_ta']}): "
            f"₹{crop['msp_inr_per_quintal']}/quintal, "
            f"{season_text}"
        )
    return "\n".join(lines)


def build_context_string(lat: float | None = None,
                         lon: float | None = None) -> str:
    """Combine weather + MSP data into one labeled block for the prompt."""
    return f"{_weather_section(lat, lon)}\n\n{_msp_section()}"
