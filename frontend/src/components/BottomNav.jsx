import React from "react";
import { useLang } from "../i18n/LanguageContext.jsx";

const ICONS = {
  ask: (
    <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
      <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
    </svg>
  ),
  weather: (
    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="9" cy="8" r="2.6" />
      <path d="M18.5 10.5a5 5 0 0 0-9.7-1.7A4 4 0 0 0 7.5 16.5h11a3 3 0 0 0-.5-6z" />
    </svg>
  ),
  mandi: (
    <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 4H4v2h16V4zm1 10v-2l-1-5H4l-1 5v2h1v6h10v-6h4v6h2v-6h1zm-9 4H6v-4h6v4zm-6-10h12l.7 3H4.3L5 6z" />
    </svg>
  ),
  farm: (
    <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21v-8" />
      <path d="M12 13c0-3.5 3-6 7-6 0 4-3 6-7 6z" />
      <path d="M12 13c0-3.5-3-6-7-6 0 4 3 6 7 6z" />
    </svg>
  ),
};

export const NAV_TABS = ["ask", "weather", "mandi", "farm"];

/**
 * Bottom tab bar: Ask · Weather · MSP · My Farm. The menu keeps only the
 * less frequent destinations (language, help, install).
 */
export default function BottomNav({ current, onSelect, disabled }) {
  const { t } = useLang();
  return (
    <nav
      aria-label={t("menu.title")}
      className="bottom-nav shrink-0 grid grid-cols-4 bg-white border-t border-surface-dark"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {NAV_TABS.map((id) => {
        const active = current === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            disabled={disabled && !active}
            aria-current={active ? "page" : undefined}
            className={`min-h-[64px] flex flex-col items-center justify-center gap-1 px-1 transition-colors
              disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary
              ${active ? "text-primary" : "text-text/70"}`}
          >
            <span className={`flex items-center justify-center w-14 h-8 rounded-full transition-colors ${active ? "bg-accent/40" : ""}`}>
              {ICONS[id]}
            </span>
            <span className={`text-xs leading-tight text-center ${active ? "font-extrabold" : "font-semibold"}`}>
              {t(`menu.${id}`)}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
