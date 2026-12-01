import React from "react";
import ScreenHeader from "../components/ScreenHeader.jsx";
import { useLang } from "../i18n/LanguageContext.jsx";

export default function HelpScreen({ onBack, canInstall, onInstall }) {
  const { t } = useLang();

  const steps = [
    { t: t("help.step1t"), d: t("help.step1d") },
    { t: t("help.step2t"), d: t("help.step2d") },
    { t: t("help.step3t"), d: t("help.step3d") },
  ];
  const examples = [t("help.ex1"), t("help.ex2"), t("help.ex3")];
  const faq = t("help.faq");

  return (
    <div className="flex flex-col min-h-screen fade-in">
      <ScreenHeader title={t("help.title")} onBack={onBack} backLabel={t("common.back")} />
      <main className="flex-1 px-5 pb-8 overflow-y-auto" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
        {/* How to use */}
        <p className="text-xs font-bold text-text/70 uppercase tracking-wide mb-2 px-1">{t("help.stepsTitle")}</p>
        <div className="flex flex-col gap-2 mb-5">
          {steps.map((st, i) => (
            <div key={i} className="bg-white rounded-2xl p-4 shadow-sm">
              <p className="font-extrabold text-text mb-1">{st.t}</p>
              <p className="text-sm text-text/70 font-medium leading-relaxed">{st.d}</p>
            </div>
          ))}
        </div>

        {/* Example questions */}
        <p className="text-xs font-bold text-text/70 uppercase tracking-wide mb-2 px-1">{t("help.examplesTitle")}</p>
        <div className="flex flex-col gap-2 mb-5">
          {examples.map((ex, i) => (
            <div key={i} className="bg-surface rounded-2xl px-4 py-3">
              <p className="text-sm text-text/70 font-medium">{ex}</p>
            </div>
          ))}
        </div>

        {/* FAQ */}
        <p className="text-xs font-bold text-text/70 uppercase tracking-wide mb-2 px-1">{t("help.faqTitle")}</p>
        <div className="flex flex-col gap-2 mb-5">
          {(Array.isArray(faq) ? faq : []).map((item, i) => (
            <details key={i} className="bg-white rounded-2xl px-4 py-3 shadow-sm group">
              <summary className="min-h-[48px] flex items-center font-bold text-text cursor-pointer list-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg">
                {item.q}
              </summary>
              <p className="text-sm text-text/70 font-medium leading-relaxed pb-1">{item.a}</p>
            </details>
          ))}
        </div>

        {/* Install */}
        {canInstall && (
          <button
            onClick={onInstall}
            className="w-full min-h-[56px] bg-accent text-primary font-bold rounded-2xl flex items-center justify-center gap-2 active:scale-[0.98] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary mb-4"
          >
            <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
              <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
            </svg>
            {t("common.installApp")}
          </button>
        )}

        {/* Contact placeholder — NOT a real number/email */}
        <div className="bg-surface rounded-2xl p-4 text-center">
          <p className="text-xs font-bold text-text/70 uppercase tracking-wide mb-1">{t("help.contactTitle")}</p>
          <p className="text-sm text-text/70 font-medium">{t("help.contactPlaceholder")}</p>
        </div>
      </main>
    </div>
  );
}
