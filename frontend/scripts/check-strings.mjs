/**
 * check-strings: parity audit for frontend/src/i18n/screenStrings.js.
 *
 * Hard fail (exit 1) when, across te/hi/kn/ta/en, any key is:
 *   - missing in a language,
 *   - present but empty/whitespace-only,
 *   - identical in ALL FOUR regional languages (likely an untranslated
 *     copy-paste), except keys ending in "Sub" (intentional bilingual
 *     English subtitles).
 * Hard fail when any `en` value contains Indic characters.
 *
 * Warn only (exit still 0) when a te/hi/kn/ta value has no characters of
 * its own script — unless the key ends in "Sub" or the value only carries
 * allow-listed brand names, units or symbols.
 *
 * Usage: npm run check:strings
 */
import { STR } from "../src/i18n/screenStrings.js";

const LANGS = ["te", "hi", "kn", "ta", "en"];
const REGIONAL = ["te", "hi", "kn", "ta"];

const SCRIPTS = {
  te: /[\u0C00-\u0C7F]/,
  hi: /[\u0900-\u097F]/,
  kn: /[\u0C80-\u0CFF]/,
  ta: /[\u0B80-\u0BFF]/,
};
// U+0C00 (first Telugu code point) is a combining mark; as a range bound it is intended.
// eslint-disable-next-line no-misleading-character-class
const INDIC_ANY = /[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0CFF]/;

// Brand names, units and symbols allowed to appear without script text.
const ALLOW = ["Kisaan Saathi", "KVK", "MSP", "°C", "km/h", "%", "…", "›", "✕", "•", "/", "(", ")", ".", ",", ":", "-", "+", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", " "];

function collectPaths(node, prefix, out) {
  if (Array.isArray(node)) {
    node.forEach((v, i) => collectPaths(v, `${prefix}.${i}`, out));
    return;
  }
  if (node && typeof node === "object") {
    for (const k of Object.keys(node)) {
      collectPaths(node[k], prefix ? `${prefix}.${k}` : k, out);
    }
    return;
  }
  out.push({ path: prefix, value: node });
}

function stripAllowed(value) {
  let rest = value;
  for (const token of ALLOW) {
    rest = rest.split(token).join("");
  }
  // Drop remaining ASCII punctuation/whitespace; anything left that is a
  // letter or digit means real untranslated prose.
  rest = rest.replace(/[\s\p{P}]/gu, "");
  return rest;
}

const byLang = {};
for (const l of LANGS) {
  const list = [];
  collectPaths(STR[l] || {}, "", list);
  byLang[l] = new Map(list.map(({ path, value }) => [path, value]));
}

const allPaths = new Set();
for (const l of LANGS) {
  for (const p of byLang[l].keys()) allPaths.add(p);
}

const problems = [];
const warnings = [];

for (const path of [...allPaths].sort()) {
  const vals = LANGS.map((l) => byLang[l].get(path));
  const missing = LANGS.filter((l) => byLang[l].get(path) === undefined);
  if (missing.length > 0) {
    problems.push(`MISSING key "${path}" in: ${missing.join(", ")}`);
    continue;
  }
  for (let i = 0; i < LANGS.length; i++) {
    const v = vals[i];
    if (typeof v !== "string" || v.trim().length === 0) {
      problems.push(`EMPTY key "${path}" in: ${LANGS[i]}`);
    }
  }
  // English must be Latin-script only.
  const enVal = byLang.en.get(path);
  if (typeof enVal === "string" && INDIC_ANY.test(enVal)) {
    problems.push(`INDIC characters in en key "${path}" = ${JSON.stringify(enVal).slice(0, 80)}`);
  }
  // Identical across the four regional languages (en excluded: it differs
  // legitimately almost everywhere).
  const reg = REGIONAL.map((l) => byLang[l].get(path)).filter((v) => typeof v === "string");
  if (
    reg.length === REGIONAL.length &&
    !path.endsWith("Sub") &&
    reg.every((v) => v === reg[0])
  ) {
    problems.push(`IDENTICAL in all 4 regional languages (untranslated?): "${path}" = ${JSON.stringify(reg[0]).slice(0, 80)}`);
  }
  // Warn-only: regional value with none of its own script.
  for (const l of REGIONAL) {
    const v = byLang[l].get(path);
    if (typeof v !== "string" || path.endsWith("Sub")) continue;
    if (!SCRIPTS[l].test(v) && stripAllowed(v).length > 0) {
      warnings.push(`NO ${l} script in "${path}" (${l}) = ${JSON.stringify(v).slice(0, 80)}`);
    }
  }
}

for (const w of warnings) console.warn(`  ! WARN: ${w}`);
if (warnings.length > 0) {
  console.warn(`${warnings.length} warning(s) above (not failures).`);
}

if (problems.length > 0) {
  console.error(`check-strings FAILED with ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`check-strings OK: ${allPaths.size} keys × 5 languages, no missing/empty/suspicious-identical strings, en is Latin-only.`);
