import React, { useEffect, useState } from "react";
import AudioPlayer from "../AudioPlayer.jsx";
import ScreenHeader from "../components/ScreenHeader.jsx";
import WeatherIcon from "../components/WeatherIcon.jsx";
import { weatherCacheKey } from "../components/TodayCard.jsx";
import { STALE_TIP_HOURS, fmtObservedTime, staleBannerText } from "../components/weatherMeta.js";
import useLocation from "../hooks/useLocation.js";
import { useLang } from "../i18n/LanguageContext.jsx";

import { API_URL, fetchWithTimeout } from "../api.js";
const LOCALES = { te: "te-IN", hi: "hi-IN", kn: "kn-IN", ta: "ta-IN", en: "en-IN" };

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

export default function WeatherScreen({ onBack }) {
  const { lang, t } = useLang();
  const loc = useLocation(t);
  const [data, setData] = useState(null);
  const [saved, setSaved] = useState(() => readCache(lang));
  const [isSavedView, setIsSavedView] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [audioUrl, setAudioUrl] = useState(null);
  const [speechLoading, setSpeechLoading] = useState(false);

  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);

  const load = async (lat, lon) => {
    setLoading(true);
    setError("");
    setIsSavedView(false);
    try {
      const resp = await fetchWithTimeout(
        `${API_URL}/weather?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&lang=${encodeURIComponent(lang)}`
      );
      if (!resp.ok) throw new Error(`weather ${resp.status}`);
      const pack = await resp.json();
      setData(pack);
      const at = Date.now();
      writeCache(lang, pack, at);
      setSaved({ data: pack, at });
    } catch {
      const cache = readCache(lang);
      if (cache?.data) {
        setData(cache.data);
        setSaved(cache);
        setIsSavedView(true);
      } else {
        setError(t("common.loadError"));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (loc.location) load(loc.location.lat, loc.location.lon);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.location?.lat, loc.location?.lon, lang]);

  const listen = async () => {
    if (!loc.location || speechLoading) return;
    setSpeechLoading(true);
    try {
      const resp = await fetchWithTimeout(
        `${API_URL}/weather/speech?lat=${encodeURIComponent(loc.location.lat)}&lon=${encodeURIComponent(loc.location.lon)}&lang=${encodeURIComponent(lang)}`
      );
      if (!resp.ok) throw new Error(`speech ${resp.status}`);
      const blob = await resp.blob();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(URL.createObjectURL(blob));
    } catch {
      setError(t("common.loadError"));
    } finally {
      setSpeechLoading(false);
    }
  };

  const fmtDay = (iso) => {
    try {
      return new Date(iso + "T12:00:00").toLocaleDateString(LOCALES[lang] || "hi-IN", { weekday: "short", day: "numeric", month: "short" });
    } catch {
      return iso;
    }
  };

  const shown = data;
  const observed = shown ? fmtObservedTime(shown.observed_at) : null;
  // Saved (offline/failed-fetch) data older than STALE_TIP_HOURS hides the
  // tip + Listen: stale advice could mislead the farmer.
  const savedAgeMs = (isSavedView && saved?.at) ? Date.now() - saved.at : 0;
  const tipTooOld = isSavedView && savedAgeMs > STALE_TIP_HOURS * 3600 * 1000;

  return (
    <div className="flex flex-col min-h-screen fade-in">
      <ScreenHeader title={t("weather.title")} onBack={onBack} backLabel={t("common.back")} />
      <main className="flex-1 px-5 pb-8 overflow-y-auto" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
        {/* Location row */}
        <div className="bg-surface rounded-2xl p-4 shadow-sm mb-4">
          {loc.location ? (
            <button
              onClick={() => { loc.save(null); setData(null); }}
              aria-label={t("weather.changeLocation")}
              className="w-full flex items-center justify-between gap-2 text-left rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="flex items-center gap-2 min-w-0">
                <svg className="w-6 h-6 text-primary shrink-0" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5S10.62 6.5 12 6.5s2.5 1.12 2.5 2.5S13.38 11.5 12 11.5z" />
                </svg>
                <span className="min-w-0">
                  <span className="font-bold text-text truncate block">{loc.location.name || t("common.myLocation")}</span>
                  {!loc.location.name && (
                    <span className="text-xs text-text/70 font-medium truncate block">
                      {loc.location.lat.toFixed(2)}, {loc.location.lon.toFixed(2)}
                    </span>
                  )}
                </span>
              </span>
              <span className="text-xs font-bold text-primary shrink-0 underline">{t("weather.changeLocation")}</span>
            </button>
          ) : (
            <p className="text-sm text-text/70 font-medium mb-3">{t("weather.needLocation")}</p>
          )}

          {!loc.location && (
            <>
              <button
                onClick={loc.requestCurrent}
                disabled={loc.locating}
                className="w-full min-h-[48px] bg-primary text-white font-bold rounded-2xl flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary mb-3"
              >
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3c-.2-2.84-2.5-5.14-5.34-5.34V4h-3.12v1.66C9.64 5.86 7.34 8.16 7.14 11H5.5v3.12h1.64c.2 2.84 2.5 5.14 5.34 5.34v1.66h3.12v-1.66c2.84-.2 5.14-2.5 5.34-5.34h1.66V11h-1.66zM12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6 6 2.69 6 6-2.69 6-6 6z" />
                </svg>
                {loc.locating ? t("weather.locating") : t("weather.useMyLocation")}
              </button>
              <div className="flex gap-2">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("weather.searchPh")}
                  aria-label={t("weather.searchPh")}
                  className="flex-1 min-w-0 min-h-[48px] bg-white rounded-2xl px-4 text-text font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
                <button
                  onClick={() => loc.search(query)}
                  disabled={loc.searching}
                  className="min-h-[48px] px-5 bg-accent text-primary font-bold rounded-2xl active:scale-95 transition-all disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {loc.searching ? t("weather.searching") : t("weather.searchBtn")}
                </button>
              </div>
              {loc.results.length > 0 && (
                <div className="mt-2 flex flex-col gap-1">
                  {loc.results.map((r, i) => (
                    <button
                      key={i}
                      onClick={() => loc.save({ lat: r.lat, lon: r.lon, name: r.name })}
                      className="min-h-[48px] text-left px-4 py-2 bg-white rounded-xl text-text font-medium active:bg-surface-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {r.name}
                    </button>
                  ))}
                </div>
              )}
              {(loc.error) && <p className="text-sm text-text/70 font-medium mt-2">{loc.error}</p>}
            </>
          )}
        </div>

        {/* Weather content */}
        {loading && !shown && (
          <div className="flex items-center justify-center py-16">
            <div className="loading-ring w-16 h-16" />
          </div>
        )}
        {error && !shown && (
          <div className="bg-white rounded-2xl p-5 shadow-sm text-center">
            <p className="text-text/70 font-medium mb-4">{error}</p>
            <button
              onClick={() => loc.location && load(loc.location.lat, loc.location.lon)}
              className="min-h-[48px] px-6 bg-primary text-white font-bold rounded-full active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {t("common.retry")}
            </button>
          </div>
        )}
        {shown && (
          <>
            {isSavedView && (
              <p className="text-xs text-text/70 font-semibold text-center mb-2">{t("weather.savedSuffix")}</p>
            )}
            {isSavedView && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 mb-3" role="status">
                <p className="text-xs font-bold text-red-800 text-center">{staleBannerText(t, savedAgeMs)}</p>
              </div>
            )}
            {/* Current */}
            <div className="bg-white rounded-2xl p-5 shadow-sm mb-4">
              <p className="text-xs font-bold text-text/70 uppercase tracking-wide mb-2">{t("weather.currentTitle")}</p>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-5xl font-extrabold text-primary">{Math.round(shown.current.temperature)}°</p>
                  <p className="text-text font-semibold mt-1">{shown.current.label}</p>
                </div>
                <span className="text-primary"><WeatherIcon kind={shown.current.kind} /></span>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-4 text-center">
                <div className="bg-surface rounded-xl py-2 px-1">
                  <p className="text-lg font-extrabold text-text">{Math.round(shown.current.humidity)}%</p>
                  <p className="text-xs text-text/70 font-medium">{t("weather.humidity")}</p>
                </div>
                <div className="bg-surface rounded-xl py-2 px-1">
                  <p className="text-lg font-extrabold text-text">{Math.round(shown.daily?.[0]?.precip_prob_max ?? 0)}%</p>
                  <p className="text-xs text-text/70 font-medium">{t("weather.rainChanceToday")}</p>
                </div>
                <div className="bg-surface rounded-xl py-2 px-1">
                  <p className="text-lg font-extrabold text-text">{Math.round(shown.current.wind)}</p>
                  <p className="text-xs text-text/70 font-medium">{t("weather.wind")} km/h</p>
                </div>
              </div>
            </div>

            {/* Tip */}
            {!tipTooOld && shown.tip?.text && (
              <div className="bg-accent/20 border-2 border-accent rounded-2xl p-4 mb-4">
                <p className="text-xs font-bold text-text/70 uppercase tracking-wide mb-1">{t("weather.tipTitle")}</p>
                <p className="text-text font-semibold leading-relaxed">{shown.tip.text}</p>
              </div>
            )}
            {tipTooOld && (
              <p className="text-xs text-text/70 font-medium leading-relaxed mb-4">{t("weather.tipHiddenOld")}</p>
            )}

            {/* 7-day strip */}
            <p className="text-xs font-bold text-text/70 uppercase tracking-wide mb-2 px-1">{t("weather.forecastTitle")}</p>
            <div className="flex flex-col gap-2 mb-4">
              {shown.daily?.map((d, i) => (
                <div key={i} className="bg-white rounded-2xl px-4 py-3 shadow-sm flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-text w-20 shrink-0">{fmtDay(d.date)}</span>
                  <span className="text-primary shrink-0"><WeatherIcon kind={d.kind} /></span>
                  <span className="text-sm font-bold text-text shrink-0">{Math.round(d.tmax)}° / {Math.round(d.tmin)}°</span>
                  <span className="shrink-0 w-16 text-right">
                    <span className="text-xs font-semibold text-text/70 block leading-tight">{Math.round(d.precip_prob_max)}%</span>
                    <span className="text-xs text-text/70 font-medium block leading-tight">{t("weather.rainChance")}</span>
                  </span>
                </div>
              ))}
            </div>

            {/* Listen */}
            {!tipTooOld && (
            <button
              onClick={listen}
              disabled={speechLoading}
              className="w-full min-h-[56px] bg-primary text-white font-bold rounded-2xl flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary mb-3"
            >
              <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z" />
              </svg>
              {speechLoading ? t("common.loading") : `${t("weather.listen")} 🔊`}
            </button>
            )}
            {audioUrl && <div className="mb-3"><AudioPlayer audioUrl={audioUrl} /></div>}

            {observed && (
              <p className="text-xs text-text/70 text-center font-medium">{t("weather.asOf")}{observed}</p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
