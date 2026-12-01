import React, { useEffect, useState } from "react";
import ScreenHeader from "../components/ScreenHeader.jsx";
import { readSavedLocation } from "../hooks/useLocation.js";
import { useLang } from "../i18n/LanguageContext.jsx";
import { STR } from "../i18n/screenStrings.js";
import { MAX_CROPS, cropLabel, normalizeCrops, toCropId } from "../farmCrops.js";

const STORAGE_KEY = "ks_farm";
// Known crops come from the bundled i18n `crops` tables (stable English ids,
// labels in every language), so they work offline and survive a language
// switch. Crops are always stored by id; see farmCrops.js.
const KNOWN_CROP_IDS = Object.keys(STR.en.crops);
const IRRIGATION = ["rain-fed", "borewell", "canal", "drip"];

export function readFarmProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function MyFarmScreen({ onBack, onNavigate }) {
  const { lang, t } = useLang();
  const [name, setName] = useState("");
  const [crops, setCrops] = useState([]);
  const [other, setOther] = useState("");
  const [land, setLand] = useState("");
  const [irrigation, setIrrigation] = useState("");
  const [location, setLocation] = useState(() => readSavedLocation());
  // "list" (crops on the field) -> "detail" (one crop) / "form" (add crops).
  const [view, setView] = useState("list");
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    const saved = readFarmProfile();
    if (saved) {
      // Older builds saved the visible label (e.g. "गेहूं"); convert to ids
      // and write back once, so the profile matches in every language.
      const ids = normalizeCrops(saved.crops, STR);
      setName(saved.name || "");
      setCrops(ids);
      setLand(saved.land_acres ?? "");
      setIrrigation(saved.irrigation || "");
      if (JSON.stringify(ids) !== JSON.stringify(saved.crops ?? [])) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...saved, crops: ids }));
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const label = (id) => cropLabel(id, lang, STR);

  const toggleCrop = (id) => {
    setCrops((prev) => prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id].slice(0, MAX_CROPS));
  };

  const addOther = () => {
    // A typed name that matches a known crop in any language becomes its id.
    const id = toCropId(other, STR);
    if (!id) return;
    setCrops((prev) => (prev.includes(id) ? prev : [...prev, id].slice(0, MAX_CROPS)));
    setOther("");
  };

  const IRR_LABELS = { "rain-fed": "irrRain", borewell: "irrBorewell", canal: "irrCanal", drip: "irrDrip" };
  const irrLabel = (v) => t(`farm.${IRR_LABELS[v] || "irrLabel"}`);

  // Inline validation: show errors under the field and block Save until
  // fixed, instead of silently dropping bad values.
  // (Loaded land_acres arrives as a number; inputs arrive as strings.)
  const landStr = typeof land === "string" ? land : String(land ?? "");
  const landTrimmed = landStr.trim();
  const landNum = landTrimmed === "" ? NaN : parseFloat(landTrimmed);
  const landError = landTrimmed !== "" && (Number.isNaN(landNum) || landNum < 0 || landNum > 1000)
    ? t("farm.landError")
    : "";
  const cropsError = crops.length > MAX_CROPS ? t("farm.cropsError") : "";
  const hasErrors = Boolean(landError || cropsError);

  const save = () => {
    if (hasErrors) return;
    const payload = {};
    if (name.trim()) payload.name = name.trim().slice(0, 60);
    if (crops.length > 0) payload.crops = crops.slice(0, MAX_CROPS);
    if (landTrimmed !== "") payload.land_acres = Math.max(0, Math.min(1000, landNum));
    if (IRRIGATION.includes(irrigation)) payload.irrigation = irrigation;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
    setView("list");
  };

  const clearAll = () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setName("");
    setCrops([]);
    setOther("");
    setLand("");
    setIrrigation("");
  };

  const openDetail = (crop) => {
    setSelected(crop);
    setView("detail");
  };

  const chip = (active) => `min-h-[48px] px-4 rounded-full font-bold text-sm border-2 transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
    active ? "bg-primary text-white border-primary" : "bg-white text-text border-surface-dark text-text/70"
  }`;

  const frame = (children) => (
    <div className="flex flex-col min-h-screen fade-in">{children}</div>
  );

  const detailRow = (label, value) => (
    <div className="bg-white rounded-2xl px-4 py-3 shadow-sm">
      <p className="text-xs font-bold text-text/70 uppercase tracking-wide mb-1">{label}</p>
      <p className="text-text font-semibold">{value || "—"}</p>
    </div>
  );

  // ── Detail view: one crop + the details taken for the farm ──
  if (view === "detail" && selected) {
    return frame(
      <>
        <ScreenHeader title={label(selected)} onBack={() => setView("list")} backLabel={t("common.back")} />
        <main className="flex-1 px-5 pb-8 overflow-y-auto flex flex-col gap-2" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
          {detailRow(t("farm.nameLabel"), name.trim() || null)}
          {detailRow(t("farm.locationLabel"), location ? (location.name || `${location.lat.toFixed(2)}, ${location.lon.toFixed(2)}`) : t("farm.noLocation"))}
          {detailRow(t("farm.landLabel"), landTrimmed !== "" && !Number.isNaN(landNum) ? String(landNum) : null)}
          {detailRow(t("farm.irrLabel"), irrigation ? irrLabel(irrigation) : null)}
        </main>
      </>
    );
  }

  // ── List view: crops on the field, in saved order ──
  if (view === "list") {
    return frame(
      <>
        <ScreenHeader title={t("farm.title")} onBack={onBack} backLabel={t("common.back")} />
        <main className="flex-1 px-5 pb-8 overflow-y-auto flex flex-col" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
          {crops.length === 0 ? (
            <p className="text-sm text-text/70 font-medium text-center py-8">{t("farm.noCrops")}</p>
          ) : (
            <div className="flex flex-col gap-2 mb-4">
              {crops.map((c) => (
                <button
                  key={c}
                  onClick={() => openDetail(c)}
                  className="w-full min-h-[56px] bg-white rounded-2xl px-4 shadow-sm flex items-center justify-between gap-2 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="font-bold text-text truncate">{label(c)}</span>
                  <span className="text-primary font-bold shrink-0">›</span>
                </button>
              ))}
            </div>
          )}
          <div className="mt-auto">
            <button
              onClick={() => setView("form")}
              className="w-full min-h-[56px] bg-primary text-white font-bold rounded-2xl active:scale-[0.98] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {t("farm.addCrops")}
            </button>
          </div>
        </main>
      </>
    );
  }

  // ── Form view: Name, Place, Choose crops, Land, Water ──
  return frame(
    <>
      <ScreenHeader title={t("farm.title")} onBack={() => setView("list")} backLabel={t("common.back")} />
      <main className="flex-1 px-5 pb-8 overflow-y-auto" style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}>
        {/* Name */}
        <label className="block text-sm font-bold text-text mb-1" htmlFor="farm-name">{t("farm.nameLabel")}</label>
        <input
          id="farm-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("farm.namePh")}
          maxLength={60}
          className="w-full min-h-[48px] bg-white rounded-2xl px-4 mb-4 text-text font-medium shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />

        {/* Location */}
        <p className="text-sm font-bold text-text mb-1">{t("farm.locationLabel")}</p>
        <button
          onClick={() => onNavigate("weather")}
          className="w-full min-h-[48px] bg-white rounded-2xl px-4 mb-4 shadow-sm flex items-center justify-between gap-2 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="min-w-0">
            <span className="text-text font-semibold truncate block">
              {location ? (location.name || t("common.myLocation")) : t("farm.noLocation")}
            </span>
            {location && !location.name && (
              <span className="text-xs text-text/70 font-medium truncate block">
                {location.lat.toFixed(2)}, {location.lon.toFixed(2)}
              </span>
            )}
          </span>
          <span className="text-xs font-bold text-primary underline shrink-0">{t("farm.setLocation")}</span>
        </button>

        {/* Crops */}
        <p className="text-sm font-bold text-text mb-2">{t("farm.cropsLabel")}</p>
        {cropsError ? (
          <p role="alert" className="text-xs font-bold text-red-700 mb-2">{cropsError}</p>
        ) : null}
        <div className="flex flex-wrap gap-2 mb-3">
          {KNOWN_CROP_IDS.map((id) => (
            <button key={id} type="button" onClick={() => toggleCrop(id)} aria-pressed={crops.includes(id)} className={chip(crops.includes(id))}>
              {label(id)}
            </button>
          ))}
          {crops.filter((c) => !KNOWN_CROP_IDS.includes(c)).map((c) => (
            <button key={c} onClick={() => toggleCrop(c)} aria-pressed={true} className={chip(true)}>
              {c} ✕
            </button>
          ))}
        </div>
        <div className="flex gap-2 mb-4">
          <input
            value={other}
            onChange={(e) => setOther(e.target.value)}
            placeholder={`${t("farm.otherLabel")}: ${t("farm.otherPh")}`}
            aria-label={t("farm.otherPh")}
            maxLength={30}
            className="flex-1 min-w-0 min-h-[48px] bg-white rounded-2xl px-4 text-text font-medium shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <button onClick={addOther} className="min-h-[48px] px-5 bg-accent text-primary font-bold rounded-2xl active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            {t("farm.addBtn")}
          </button>
        </div>

        {/* Land */}
        <label className="block text-sm font-bold text-text mb-1" htmlFor="farm-land">{t("farm.landLabel")}</label>
        <input
          id="farm-land"
          value={land}
          onChange={(e) => setLand(e.target.value)}
          placeholder={t("farm.landPh")}
          inputMode="decimal"
          aria-invalid={landError ? "true" : "false"}
          className="w-full min-h-[48px] bg-white rounded-2xl px-4 mb-1 text-text font-medium shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        {landError ? (
          <p role="alert" className="text-xs font-bold text-red-700 mb-3">{landError}</p>
        ) : (
          <div className="mb-3" />
        )}

        {/* Irrigation */}
        <p className="text-sm font-bold text-text mb-2">{t("farm.irrLabel")}</p>
        <div className="flex flex-wrap gap-2 mb-5">
          {IRRIGATION.map((v) => (
            <button key={v} onClick={() => setIrrigation(v)} aria-pressed={irrigation === v} className={chip(irrigation === v)}>
              {irrLabel(v)}
            </button>
          ))}
        </div>

        <button
          onClick={save}
          disabled={hasErrors}
          className="w-full min-h-[56px] bg-primary text-white font-bold rounded-2xl active:scale-[0.98] transition-all disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary mb-2"
        >
          {t("farm.saveBtn")}
        </button>
        <button
          onClick={clearAll}
          className="w-full min-h-[48px] text-primary font-semibold text-sm hover:underline bg-transparent border-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl mb-4"
        >
          {t("farm.clearAll")}
        </button>
        <p className="text-xs text-text/70 text-center leading-relaxed px-2">{t("farm.privacyNote")}</p>
      </main>
    </>
  );
}
