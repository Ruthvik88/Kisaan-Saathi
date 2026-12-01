/**
 * Farm crops are stored by a STABLE id (the English key used in the
 * `crops` i18n tables, e.g. "Rice (Paddy)"), never by the label shown in
 * the current language. Older builds saved the visible label, so a crop
 * picked in Hindi stopped matching after switching to Telugu; toCropId()
 * maps any saved label back to its id. Custom crops are kept as typed.
 */

export const MAX_CROPS = 5;

/** Every known crop id across all language tables. */
function knownIds(strings) {
  const ids = new Set();
  for (const table of Object.values(strings || {})) {
    for (const id of Object.keys(table?.crops || {})) ids.add(id);
  }
  return ids;
}

/** Map a saved crop (id or label in any language) to its stable id. */
export function toCropId(value, strings) {
  const v = String(value ?? "").trim();
  if (!v) return "";
  const ids = knownIds(strings);
  if (ids.has(v)) return v;
  const lower = v.toLowerCase();
  for (const table of Object.values(strings || {})) {
    for (const [id, label] of Object.entries(table?.crops || {})) {
      if (typeof label === "string" && label.trim().toLowerCase() === lower) return id;
    }
  }
  for (const id of ids) {
    if (id.toLowerCase() === lower) return id;
  }
  return v;
}

/** Saved crop list -> unique stable ids, at most MAX_CROPS. */
export function normalizeCrops(list, strings) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const id = toCropId(item, strings);
    if (id && !out.includes(id)) out.push(id);
    if (out.length >= MAX_CROPS) break;
  }
  return out;
}

/** Label to show for a crop id in `lang` (custom crops show as typed). */
export function cropLabel(id, lang, strings) {
  return strings?.[lang]?.crops?.[id] || strings?.en?.crops?.[id] || id;
}
