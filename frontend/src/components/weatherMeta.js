/**
 * Shared helpers for saved-weather honesty (home Today card + Weather screen).
 * No Date/timezone conversion anywhere: the observation clock time is read
 * straight out of the Open-Meteo local-time string the backend returns.
 */

// Saved packs older than this hide the farming tip + Listen button.
export const STALE_TIP_HOURS = 6;

/** "2026-10-11T14:30" -> "14:30". Returns null when unusable. */
export function fmtObservedTime(observedAt) {
  if (typeof observedAt !== "string") return null;
  const m = observedAt.match(/T(\d{2}:\d{2})/);
  return m ? m[1] : null;
}

/** Localized "Saved <age> ago…" banner text for a saved pack's age. */
export function staleBannerText(t, ageMs) {
  const mins = Math.floor(Math.max(0, ageMs) / 60000);
  if (mins < 1) return t("weather.staleJustNow");
  if (mins < 60) return t("weather.staleMinutes").replace("{n}", String(mins));
  return t("weather.staleHours").replace("{n}", String(Math.floor(mins / 60)));
}
