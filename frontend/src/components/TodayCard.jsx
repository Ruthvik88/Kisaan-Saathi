import React, { useEffect, useRef, useState } from "react";
import WeatherIcon from "./WeatherIcon.jsx";
import { readSavedLocation } from "../hooks/useLocation.js";
import { useLang } from "../i18n/LanguageContext.jsx";
import { STALE_TIP_HOURS, fmtObservedTime, staleBannerText } from "./weatherMeta.js";

import { API_URL, fetchWithTimeout } from "../api.js";
const STALE_MS = 10 * 60 * 1000;

// Weather cache is keyed by language: the stored pack carries localized tip
// text and labels, so a Hindi pack must never render under Telugu (or any
// other language switch). Same key scheme is used by WeatherScreen.
export function weatherCacheKey(lang) {
  return `ks_weather_last_${lang}`;
}

function readCache(lang) {
  try {
    const raw = localStorage.getItem(weatherCacheKey(lang));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCache(lang, data, at) {
  try {
    localStorage.setItem(weatherCacheKey(lang), JSON.stringify({ data, at }));
  } catch {
    // cache write optional
  }
}

/**
 * TodayCard: home-screen weather glance. Fetches GET /weather once on mount
 * (only when a location is saved and the device is online), reusing the
 * language-keyed cache when it is fresher than 10 minutes. The Listen
 * button plays GET /weather/speech through a single Audio object.
 */
export default function TodayCard({ onOpenWeather }) {
  const { lang, t } = useLang();
  const [pack, setPack] = useState(null); // { data, at, saved }
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [speech, setSpeech] = useState("idle"); // idle | loading | playing | error
  const [loc] = useState(() => readSavedLocation());
  const audioRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    if (!loc) {
      setLoading(false);
      return undefined;
    }
    const cached = readCache(lang);
    const fresh = cached?.data && (Date.now() - cached.at) < STALE_MS;
    if (fresh) {
      setPack({ data: cached.data, at: cached.at, saved: false });
      setLoading(false);
      return undefined;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (cached?.data) setPack({ data: cached.data, at: cached.at, saved: true });
      else setFailed(true);
      setLoading(false);
      return undefined;
    }
    (async () => {
      try {
        const resp = await fetchWithTimeout(
          `${API_URL}/weather?lat=${encodeURIComponent(loc.lat)}&lon=${encodeURIComponent(loc.lon)}&lang=${encodeURIComponent(lang)}`
        );
        if (!resp.ok) throw new Error(`weather ${resp.status}`);
        const data = await resp.json();
        if (cancelled) return;
        const at = Date.now();
        setPack({ data, at, saved: false });
        writeCache(lang, data, at);
      } catch {
        if (cancelled) return;
        if (cached?.data) setPack({ data: cached.data, at: cached.at, saved: true });
        else setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [lang, loc]);

  // Stop audio when the card unmounts (navigation away from home).
  useEffect(() => () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
  }, []);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setSpeech("idle");
  };

  const toggleListen = async (e) => {
    e.stopPropagation();
    if (speech === "playing") {
      stopAudio();
      return;
    }
    if (speech === "loading" || !loc) return;
    stopAudio();
    setSpeech("loading");
    try {
      const resp = await fetchWithTimeout(
        `${API_URL}/weather/speech?lat=${encodeURIComponent(loc.lat)}&lon=${encodeURIComponent(loc.lon)}&lang=${encodeURIComponent(lang)}`
      );
      if (!resp.ok) throw new Error(`speech ${resp.status}`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        if (audioRef.current === audio) audioRef.current = null;
        setSpeech("idle");
      };
      await audio.play();
      setSpeech("playing");
    } catch {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      setSpeech("error");
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl bg-surface p-4 shadow-sm animate-pulse" aria-hidden="true">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 rounded-full bg-surface-dark" />
          <div className="h-6 w-24 rounded bg-surface-dark" />
          <div className="h-4 w-16 rounded bg-surface-dark ml-auto" />
        </div>
        <div className="h-4 w-full rounded bg-surface-dark mb-2" />
        <div className="h-4 w-2/3 rounded bg-surface-dark" />
      </div>
    );
  }

  if (!loc) {
    return (
      <div className="rounded-2xl bg-surface p-4 shadow-sm text-center">
        <p className="text-2xl mb-1" aria-hidden="true">🌤️</p>
        <button
          onClick={onOpenWeather}
          className="min-h-[48px] px-5 bg-primary text-white text-sm font-bold rounded-full active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {t("home.setLocation")}
        </button>
      </div>
    );
  }

  if (failed || !pack) {
    return (
      <div className="rounded-2xl bg-surface p-4 shadow-sm text-center">
        <p className="text-sm text-text/70 font-medium">{t("home.unavailable")}</p>
      </div>
    );
  }

  const cur = pack.data.current || {};
  const rainPct = Math.round(pack.data.daily?.[0]?.precip_prob_max ?? 0);
  const coords = `${loc.lat.toFixed(2)}, ${loc.lon.toFixed(2)}`;
  const observed = fmtObservedTime(pack.data.observed_at);
  // A saved pack older than STALE_TIP_HOURS hides tip + Listen (stale advice
  // could mislead); the banner below always shows for saved data.
  const tipTooOld = Boolean(pack.saved) && (Date.now() - pack.at) > STALE_TIP_HOURS * 3600 * 1000;

  // The whole card is clickable for touch users, but the only focusable
  // control for opening the Weather screen is the heading button: an
  // element with role="button" must not contain another button (Listen).
  return (
    <div
      onClick={onOpenWeather}
      className="rounded-2xl bg-surface p-4 shadow-sm cursor-pointer"
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onOpenWeather(); }}
          className="text-xs font-bold text-text/70 uppercase tracking-wide rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {t("home.today")} <span aria-hidden="true">›</span>
        </button>
        {pack.saved && (
          <p className="text-xs text-text/70 font-semibold">{t("home.saved")}</p>
        )}
      </div>
      {pack.saved && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 mb-3" role="status">
          <p className="text-xs font-bold text-red-800">{staleBannerText(t, Date.now() - pack.at)}</p>
        </div>
      )}
      <div className="flex items-center gap-3">
        <span className="text-primary shrink-0"><WeatherIcon kind={cur.kind} /></span>
        <p className="text-3xl font-extrabold text-text">{Math.round(cur.temperature ?? 0)}°C</p>
        <div className="ml-auto text-right min-w-0">
          <p className="text-sm font-extrabold text-text">🌧️ {rainPct}%</p>
          <p className="text-xs text-text/70 font-semibold">{t("weather.rainChanceToday")}</p>
          <p className="text-xs text-text/70 font-medium truncate max-w-[120px]">{loc.name || t("common.myLocation")}</p>
          {!loc.name && (
            <p className="text-xs text-text/70 font-medium truncate max-w-[120px]">{coords}</p>
          )}
        </div>
      </div>
      {observed && (
        <p className="text-xs text-text/70 font-medium mt-1">{t("weather.asOf")}{observed}</p>
      )}
      {!tipTooOld && pack.data.tip?.text && (
        <p className={`text-sm font-medium leading-relaxed mt-2 rounded-lg ${pack.data.tip.code && pack.data.tip.code !== "neutral" ? "tip-alert text-text px-2 py-1" : "text-text/70"}`}>{pack.data.tip.text}</p>
      )}
      {tipTooOld && (
        <p className="text-xs text-text/70 font-medium leading-relaxed mt-2">{t("weather.tipHiddenOld")}</p>
      )}
      {!tipTooOld && (
      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={toggleListen}
          aria-label={speech === "playing" ? t("home.stop") : t("home.listen")}
          className="min-h-[44px] px-4 bg-primary text-white text-sm font-bold rounded-full flex items-center gap-2 active:scale-95 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          disabled={speech === "loading"}
        >
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
            {speech === "playing"
              ? (<><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></>)
              : (<path d="M8 5v14l11-7z" />)}
          </svg>
          {speech === "loading" ? "…" : speech === "playing" ? t("home.stop") : t("home.listen")}
        </button>
        {speech === "error" && (
          <p className="text-xs text-text/70 font-medium">{t("home.unavailable")}</p>
        )}
      </div>
      )}
    </div>
  );
}
