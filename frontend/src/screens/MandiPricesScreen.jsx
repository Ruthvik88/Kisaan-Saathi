import React, { useEffect, useState } from "react";
import ScreenHeader from "../components/ScreenHeader.jsx";
import { useLang } from "../i18n/LanguageContext.jsx";

import { API_URL, fetchWithTimeout } from "../api.js";
const CACHE_KEY = "ks_msp_last";
const LOCALES = { te: "te-IN", hi: "hi-IN", kn: "kn-IN", ta: "ta-IN", en: "en-IN" };
// Show the outdated-price notice when the file's data date is older than this.
const STALE_MSP_DAYS = 180;

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function MandiPricesScreen({ onBack }) {
  const { lang, t } = useLang();
  const [payload, setPayload] = useState(null); // { crops, seasons, units, at, saved }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetchWithTimeout(`${API_URL}/msp?lang=${encodeURIComponent(lang)}`);
        if (!resp.ok) throw new Error(`msp ${resp.status}`);
        const body = await resp.json();
        if (cancelled) return;
        const at = Date.now();
        setPayload({ ...body, at, saved: false });
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ ...body, at }));
        } catch {
          // cache write optional
        }
      } catch {
        if (cancelled) return;
        const cache = readCache();
        if (cache?.crops) {
          setPayload({ ...cache, saved: true });
        } else {
          setError(t("common.loadError"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [lang, t]);

  const crops = payload?.crops || [];
  const seasons = payload?.seasons || {};
  const units = payload?.units || {};
  // Backend sends every language at once; the frontend picks by current
  // lang, so switching is instant — including from the cached response.
  const pickName = (c) => c.names?.[lang] || c.names?.en || "";
  const seasonName = (season) =>
    seasons?.[season]?.[lang] || t(`mandi.season${season}`) || season;
  const unit = units?.per_quintal?.[lang] || t("mandi.perQuintal");

  const q = query.trim().toLowerCase();
  const filtered = crops.filter((c) => {
    if (!q) return true;
    const names = c.names || {};
    return Object.values(names).some(
      (n) => typeof n === "string" && n.toLowerCase().includes(q)
    );
  });

  const updatedAt = payload?.at
    ? new Date(payload.at).toLocaleString(LOCALES[lang] || "hi-IN", {
        day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
      })
    : null;

  // Unique crop seasons in this response, localized ("Rabi, Kharif" style).
  const seasonList = [...new Set(crops.map((c) => seasonName(c.season)).filter(Boolean))].join(", ");
  // data_as_of comes straight from msp_data.json (currently the "2024-25"
  // season label). Unparseable or older than STALE_MSP_DAYS -> stale notice.
  const dataDate = payload?.data_as_of || null;
  const dataDateMs = dataDate ? Date.parse(dataDate) : NaN;
  const mspStale = !dataDate || Number.isNaN(dataDateMs) || (Date.now() - dataDateMs) > STALE_MSP_DAYS * 86400 * 1000;

  return (
    <div className="flex flex-col min-h-screen fade-in">
      <ScreenHeader title={t("mandi.title")} onBack={onBack} backLabel={t("common.back")} />
      <main className="flex-1 px-5 pb-8 overflow-y-auto" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
        <div className="flex items-center justify-center gap-2 mb-1">
          <span className="text-xs font-extrabold bg-accent/40 text-primary px-2 py-0.5 rounded-full tracking-wide">BETA</span>
          <p className="text-xs text-text/70 font-semibold">{t("mandi.betaNote")}</p>
        </div>
        {seasonList ? (
          <p className="text-sm font-bold text-primary text-center mb-1">MSP {seasonList}</p>
        ) : null}
        {dataDate ? (
          <p className="text-xs text-text/70 text-center font-medium mb-3">
            {t("mandi.dataAsOf").replace("{date}", dataDate)}
          </p>
        ) : null}
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("mandi.searchPh")}
          aria-label={t("mandi.searchPh")}
          className="w-full min-h-[48px] bg-white rounded-2xl px-4 mb-4 text-text font-medium shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />

        {loading && (
          <div className="flex items-center justify-center py-16">
            <div className="loading-ring w-16 h-16" />
          </div>
        )}

        {!loading && error && crops.length === 0 && (
          <div className="bg-white rounded-2xl p-5 shadow-sm text-center">
            <p className="text-text/70 font-medium mb-4">{error}</p>
            <button
              onClick={() => window.location.reload()}
              className="min-h-[48px] px-6 bg-primary text-white font-bold rounded-full active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {t("common.retry")}
            </button>
          </div>
        )}

        {!loading && crops.length > 0 && (
          <>
            {mspStale && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 mb-3" role="status">
                <p className="text-xs font-bold text-red-800 text-center">{t("mandi.staleNotice")}</p>
              </div>
            )}
            {payload?.saved && (
              <p className="text-xs text-text/70 font-semibold text-center mb-2">{t("mandi.savedSuffix")}</p>
            )}
            {filtered.length === 0 && (
              <p className="text-center text-text/70 font-medium py-8">{t("mandi.noResults")}</p>
            )}
            <div className="flex flex-col gap-3 mb-4">
              {filtered.map((c, i) => (
                <div key={i} className="bg-white rounded-2xl p-4 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-lg font-extrabold text-text leading-tight">{pickName(c)}</p>
                      <p className="text-xs text-text/70 font-medium">MSP {seasonName(c.season)}</p>
                    </div>
                    <p className="text-xl font-extrabold text-primary whitespace-nowrap">
                      ₹{Number(c.price_inr_per_quintal).toLocaleString("en-IN")}
                      <span className="text-xs font-semibold text-text/70">{unit}</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
            {updatedAt && (
              <p className="text-xs text-text/70 text-center font-medium mb-2">
                {t("mandi.updatedPrefix")}{updatedAt}
              </p>
            )}
            <div className="bg-surface rounded-2xl p-4">
              <p className="text-sm text-text/70 font-medium leading-relaxed text-center">{t("mandi.mspNote")}</p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
