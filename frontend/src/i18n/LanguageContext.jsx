import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { STR } from "./screenStrings.js";
import { EN } from "./en.js";

export const VALID_LANGS = ["te", "hi", "kn", "ta", "en"];
// First-launch auto-preselect stays limited to regional languages:
// English is never auto-selected, only picked by the user.
export const AUTO_PRESELECT_LANGS = ["te", "hi", "kn", "ta"];
const STORE_KEY = "ks_lang";
// Keys from older builds; migrated into ks_lang on first read, then removed.
const LEGACY_KEYS = ["lang", "language"];

function readStoredLang() {
  try {
    let v = localStorage.getItem(STORE_KEY);
    if (!v) {
      for (const k of LEGACY_KEYS) {
        const old = localStorage.getItem(k);
        if (VALID_LANGS.includes(old)) {
          v = old;
          break;
        }
      }
      if (v) {
        try {
          localStorage.setItem(STORE_KEY, v);
        } catch {
          // ignore
        }
      }
      for (const k of LEGACY_KEYS) {
        try {
          localStorage.removeItem(k);
        } catch {
          // ignore
        }
      }
    }
    return VALID_LANGS.includes(v) ? v : null;
  } catch {
    return null;
  }
}

export function hasStoredLang() {
  return readStoredLang() !== null;
}

function lookup(obj, path) {
  if (!obj || typeof obj !== "object") return undefined;
  return path.split(".").reduce(
    (node, part) =>
      node && typeof node === "object" && part in node ? node[part] : undefined,
    obj
  );
}

const LangContext = createContext({
  lang: "hi",
  setLang: () => {},
  t: (path) => path,
});

/**
 * Single source of truth for UI language. Initialized SYNCHRONOUSLY from
 * localStorage via a lazy useState initializer, so there is no flash of a
 * wrong language on load. Persisted on every change. Missing keys fall back
 * to English (never silently to Hindi) with a dev-only console.warn.
 */
export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => readStoredLang() || "hi");

  const setLang = useCallback((code) => {
    if (!VALID_LANGS.includes(code)) return;
    try {
      localStorage.setItem(STORE_KEY, code);
    } catch {
      // ignore (private mode etc.)
    }
    setLangState(code);
  }, []);

  useEffect(() => {
    try {
      document.documentElement.lang = lang;
    } catch {
      // ignore (non-browser env)
    }
  }, [lang]);

  const t = useCallback(
    (path) => {
      const v = lookup(STR[lang], path);
      if (v !== undefined) return v;
      if (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.DEV) {
        console.warn(`[i18n] missing key "${path}" for lang "${lang}", falling back to English`);
      }
      const en = lookup(EN, path);
      return en !== undefined ? en : path;
    },
    [lang]
  );

  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>;
}

export function useLang() {
  return useContext(LangContext);
}
