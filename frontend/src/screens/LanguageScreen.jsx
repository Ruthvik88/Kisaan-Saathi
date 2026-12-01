import React, { useState } from "react";
import { LANGUAGES } from "../LanguagePicker.jsx";
import { useLang, AUTO_PRESELECT_LANGS } from "../i18n/LanguageContext.jsx";
import ScreenHeader from "../components/ScreenHeader.jsx";

function fromNavigator() {
  try {
    const raw = (navigator.language || "").toLowerCase().split("-")[0];
    return AUTO_PRESELECT_LANGS.includes(raw) ? raw : null;
  } catch {
    return null;
  }
}

/**
 * LanguageScreen with a `mode` prop:
 * - mode="firstlaunch": no back header. Nothing preselected unless
 *   navigator.language maps to a supported language.
 * - mode="menu": back header, current language preselected.
 *
 * Selecting a card calls setLang IMMEDIATELY, so the whole UI (including
 * this screen) switches live. Continue only navigates onward.
 */
export default function LanguageScreen({ mode = "menu", onBack, onDone }) {
  const { lang, setLang, t } = useLang();
  const [picked, setPicked] = useState(() =>
    mode === "menu" ? lang : fromNavigator()
  );

  const select = (code) => {
    setPicked(code);
    setLang(code);
  };

  const decided = picked !== null && picked !== undefined;
  const title = decided ? t("language.title") : "भाषा / భాష / ಭಾಷೆ / மொழி / Language";

  return (
    <div className="flex flex-col min-h-screen fade-in">
      {mode === "menu" && (
        <ScreenHeader title={title} onBack={onBack} backLabel={t("common.back")} />
      )}
      <main className="flex-1 px-5 pb-8 overflow-y-auto flex flex-col" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
        {mode === "firstlaunch" && (
          <h1 className="text-2xl font-extrabold text-primary text-center pt-10 mb-1">{title}</h1>
        )}
        <p className={`text-center text-text/70 font-medium ${mode === "firstlaunch" ? "mb-6" : "mb-4"}`}>{t("language.subtitle")}</p>

        <div className="flex flex-col gap-3 mb-6" role="radiogroup" aria-label={title}>
          {LANGUAGES.map((item) => {
            const selected = picked === item.code;
            return (
              <button
                key={item.code}
                role="radio"
                aria-checked={selected}
                onClick={() => select(item.code)}
                className={`min-h-[72px] flex items-center gap-3 px-4 rounded-2xl text-left transition-all active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  selected ? "bg-white shadow-md border-2 border-primary" : "bg-surface shadow-sm border-2 border-transparent"
                }`}
              >
                <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${selected ? "bg-primary text-white" : "bg-surface-dark text-transparent"}`}>
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                  </svg>
                </span>
                <span className="flex flex-col min-w-0">
                  <span className="text-lg font-extrabold text-text leading-tight">{item.native}</span>
                  <span className="text-xs text-text/70 font-medium">{item.english}</span>
                </span>
              </button>
            );
          })}
        </div>

        <button
          onClick={onDone}
          disabled={!decided}
          className="w-full min-h-[56px] bg-primary text-white font-bold rounded-2xl active:scale-[0.98] transition-all disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {t("language.continue")}
        </button>
      </main>
    </div>
  );
}
