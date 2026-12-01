import React from "react";

/**
 * ScreenHeader: back arrow at left, centered title, empty right cell —
 * same three-column pattern as the home header so the title stays centered.
 */
export default function ScreenHeader({ title, onBack, backLabel }) {
  return (
    <header
      className="grid grid-cols-[1fr_auto_1fr] items-center px-5 pb-3"
      style={{ paddingTop: "max(1.5rem, env(safe-area-inset-top))" }}
    >
      <div className="flex justify-start">
        <button
          onClick={onBack}
          aria-label={backLabel || "Back"}
          className="w-12 h-12 rounded-full bg-surface flex items-center justify-center hover:bg-surface-dark transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <svg className="w-5 h-5 text-primary" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
      </div>
      <h1 className="text-xl font-extrabold text-primary text-center whitespace-nowrap px-2">{title}</h1>
      <div className="flex justify-end" aria-hidden="true">
        <div className="w-12 h-12" />
      </div>
    </header>
  );
}
