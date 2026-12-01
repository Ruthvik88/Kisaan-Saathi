import React, { useEffect } from "react";
import { useLang } from "../i18n/LanguageContext.jsx";

const ICONS = {
  language: (
    <path d="M12.87 15.07l-2.54-2.51 2.51-2.52c.2-.2.2-.51 0-.71s-.51-.2-.71 0l-2.51 2.52-2.51-2.52c-.2-.2-.51-.2-.71 0s-.2.51 0 .71l2.51 2.52-2.51 2.51c-.2.2-.2.51 0 .71.1.1.23.15.35.15s.26-.05.36-.15l2.51-2.51 2.54 2.51c.1.1.23.15.35.15s.26-.05.36-.15c.2-.2.2-.51 0-.71zM11.5 2C6.81 2 3 5.81 3 10.5S6.81 19 11.5 19h.5v2.5c0 .28.22.5.5.5.14 0 .27-.06.36-.15l4.41-4.41c.2-.2.2-.51 0-.71l-4.41-4.41c-.09-.09-.22-.15-.36-.15-.28 0-.5.22-.5.5V15h-.5C7.36 15 4 11.64 4 7.5S7.36 2 11.5 2H12v3h-.5z" />
  ),
  help: (
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 17h-2v-2h2v2zm2.07-7.75l-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H8c0-2.21 1.79-4 4-4s4 1.79 4 4c0 .88-.36 1.68-.93 2.25z" />
  ),
  install: (
    <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
  ),
  close: (
    <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
  ),
};

/**
 * HamburgerMenu: slide-in drawer for the less frequent destinations
 * (language, help, install); the main ones are in the bottom tab bar.
 * Backdrop click, Escape, item tap close it.
 * Body scroll is locked while open.
 */
export default function HamburgerMenu({ open, onClose, onNavigate, canInstall, onInstall }) {
  const { t } = useLang();
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  const items = [
    { id: "language", icon: "language", label: t("menu.language"), sub: t("menu.languageSub") },
    { id: "help", icon: "help", label: t("menu.help"), sub: t("menu.helpSub") },
  ];

  const go = (id) => {
    onClose();
    onNavigate(id);
  };

  return (
    <div className="absolute inset-0 z-50" role="dialog" aria-modal="true" aria-label={t("menu.title")}>
      <div
        className="absolute inset-0 bg-text/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <nav className="absolute left-0 top-0 bottom-0 w-[300px] max-w-[85%] bg-background shadow-xl flex flex-col fade-in overflow-y-auto">
        <div className="flex items-center justify-between px-5 pt-6 pb-3">
          <h2 className="text-xl font-extrabold text-primary flex items-center gap-2">
            <span>🚜</span><span>Kisaan Saathi</span>
          </h2>
          <button
            onClick={onClose}
            aria-label={t("menu.close")}
            className="w-12 h-12 rounded-full bg-surface flex items-center justify-center hover:bg-surface-dark transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <svg className="w-5 h-5 text-primary" fill="currentColor" viewBox="0 0 24 24">{ICONS.close}</svg>
          </button>
        </div>
        <p className="px-5 pb-2 text-sm font-semibold text-text/70">{t("menu.title")}</p>
        <div className="flex flex-col px-3 pb-6">
          {items.map((item) => (
            <button
              key={item.id}
              onClick={() => go(item.id)}
              className="min-h-[56px] flex items-center gap-3 px-3 py-2 rounded-2xl hover:bg-surface active:bg-surface-dark transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="w-11 h-11 rounded-xl bg-surface flex items-center justify-center shrink-0">
                <svg className="w-6 h-6 text-primary" fill="currentColor" viewBox="0 0 24 24">{ICONS[item.icon]}</svg>
              </span>
              <span className="flex flex-col min-w-0">
                <span className="text-base font-bold text-text leading-tight">{item.label}</span>
                {item.sub !== item.label && (
                  <span className="text-xs text-text/70 font-medium">{item.sub}</span>
                )}
              </span>
            </button>
          ))}
          {canInstall && (
            <button
              onClick={() => { onClose(); onInstall(); }}
              className="min-h-[56px] flex items-center gap-3 px-3 py-2 rounded-2xl hover:bg-surface active:bg-surface-dark transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="w-11 h-11 rounded-xl bg-accent flex items-center justify-center shrink-0">
                <svg className="w-6 h-6 text-primary" fill="currentColor" viewBox="0 0 24 24">{ICONS.install}</svg>
              </span>
              <span className="flex flex-col min-w-0">
                <span className="text-base font-bold text-text leading-tight">{t("common.installApp")}</span>
                <span className="text-xs text-text/70 font-medium">{t("common.installAppSub")}</span>
              </span>
            </button>
          )}
        </div>
      </nav>
    </div>
  );
}

export function HamburgerButton({ onClick, disabled, label, expanded }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-expanded={expanded ? "true" : "false"}
      aria-label={label || "Menu"}
      className="w-12 h-12 rounded-full bg-surface flex items-center justify-center hover:bg-surface-dark transition-colors disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <svg className="w-6 h-6 text-primary" fill="currentColor" viewBox="0 0 24 24">
        <path d="M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z" />
      </svg>
    </button>
  );
}
