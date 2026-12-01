import React, { useState } from "react";
import ScreenHeader from "../components/ScreenHeader.jsx";
import { readFarmProfile } from "./MyFarmScreen.jsx";
import { useLang } from "../i18n/LanguageContext.jsx";
import { VALID_LANGS } from "../i18n/LanguageContext.jsx";
import { weatherCacheKey } from "../components/TodayCard.jsx";

import { API_URL } from "../api.js";

function readJSON(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readAnyWeatherCache() {
  for (const l of VALID_LANGS) {
    const hit = readJSON(weatherCacheKey(l));
    if (hit?.data) return hit;
  }
  // Legacy single-key cache from older builds.
  return readJSON("ks_weather_last");
}

/**
 * OfflineScreen: shown ONLY when navigator.onLine is false at failure time.
 * Offers retry (navigator.onLine + short-timeout GET /health) and links to
 * locally cached content (last weather, last MSP list, My Farm).
 */
export default function OfflineScreen({ onBack, onRetrySuccess, onNavigate }) {
  const { t } = useLang();
  const [checking, setChecking] = useState(false);

  const weatherCache = readAnyWeatherCache();
  const mspCache = readJSON("ks_msp_last");
  const farm = readFarmProfile();
  const hasAny = Boolean(weatherCache?.data || mspCache?.crops || farm);

  const retry = async () => {
    setChecking(true);
    try {
      if (!navigator.onLine) return;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const resp = await fetch(`${API_URL}/health`, { signal: ctrl.signal });
        if (resp.ok) {
          onRetrySuccess();
          return;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // still offline / backend unreachable — stay on this screen
    } finally {
      setChecking(false);
    }
  };

  const linkCls = "w-full min-h-[56px] bg-white rounded-2xl px-4 shadow-sm flex items-center justify-between gap-2 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";

  return (
    <div className="flex flex-col min-h-screen fade-in">
      <ScreenHeader title={t("offline.title")} onBack={onBack} backLabel={t("common.back")} />
      <main className="flex-1 px-5 pb-8 overflow-y-auto flex flex-col items-center" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
        <div className="w-24 h-24 bg-white rounded-3xl shadow-sm flex items-center justify-center mb-4">
          <svg className="w-12 h-12 text-text/70" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.288 15.038a5.25 5.25 0 017.424 0M5.106 11.856c3.807-3.808 9.98-3.808 13.788 0M1.924 8.674c5.565-5.565 14.587-5.565 20.152 0M12.53 18.22l-.53.53-.53-.53a.75.75 0 011.06 0z" />
          </svg>
        </div>
        <h2 className="text-xl font-bold text-text text-center mb-2">{t("offline.title")}</h2>
        <p className="text-sm text-text/70 text-center mb-5 max-w-xs leading-relaxed">{t("offline.message")}</p>

        <button
          onClick={retry}
          disabled={checking}
          className="w-full max-w-xs min-h-[56px] bg-primary text-white font-bold rounded-full active:scale-[0.98] transition-all disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary mb-5"
        >
          {checking ? t("common.loading") : t("offline.retryBtn")}
        </button>

        <p className="w-full text-xs font-bold text-text/70 uppercase tracking-wide mb-2 px-1">{t("offline.cachedTitle")}</p>
        {!hasAny && (
          <p className="text-sm text-text/70 font-medium py-4">{t("offline.noneCached")}</p>
        )}
        <div className="w-full flex flex-col gap-2">
          {weatherCache?.data && (
            <button onClick={() => onNavigate("weather")} className={linkCls}>
              <span className="font-bold text-text">🌤️ {t("offline.cachedWeather")}</span>
              <span className="text-primary font-bold">›</span>
            </button>
          )}
          {mspCache?.crops && (
            <button onClick={() => onNavigate("mandi")} className={linkCls}>
              <span className="font-bold text-text">🏪 {t("offline.cachedMandi")}</span>
              <span className="text-primary font-bold">›</span>
            </button>
          )}
          {farm && (
            <button onClick={() => onNavigate("farm")} className={linkCls}>
              <span className="font-bold text-text">🚜 {t("offline.cachedFarm")}</span>
              <span className="text-primary font-bold">›</span>
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
