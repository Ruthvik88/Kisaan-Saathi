import { describe, expect, it } from "vitest";
import { cropLabel, normalizeCrops, toCropId } from "./farmCrops.js";

const STRINGS = {
  hi: { crops: { Wheat: "गेहूं", "Rice (Paddy)": "धान" } },
  te: { crops: { Wheat: "గోధుమలు", "Rice (Paddy)": "వరి (ధాన్యం)" } },
  en: { crops: { Wheat: "Wheat", "Rice (Paddy)": "Rice (paddy)" } },
};

describe("toCropId", () => {
  it("maps a label saved in any language back to the stable id", () => {
    expect(toCropId("गेहूं", STRINGS)).toBe("Wheat");
    expect(toCropId("వరి (ధాన్యం)", STRINGS)).toBe("Rice (Paddy)");
    expect(toCropId("rice (paddy)", STRINGS)).toBe("Rice (Paddy)");
  });

  it("keeps ids and custom crops as they are", () => {
    expect(toCropId("Wheat", STRINGS)).toBe("Wheat");
    expect(toCropId("  Ragi  ", STRINGS)).toBe("Ragi");
  });
});

describe("normalizeCrops", () => {
  it("converts labels to ids, removes duplicates and keeps at most five", () => {
    const saved = ["गेहूं", "Wheat", "గోధుమలు", "Ragi", "Jowar", "Bajra", "Tur", "Chana"];
    expect(normalizeCrops(saved, STRINGS)).toEqual(["Wheat", "Ragi", "Jowar", "Bajra", "Tur"]);
  });

  it("ignores non-string and empty entries", () => {
    expect(normalizeCrops([null, "", 5, "धान"], STRINGS)).toEqual(["Rice (Paddy)"]);
    expect(normalizeCrops("Wheat", STRINGS)).toEqual([]);
  });
});

describe("cropLabel", () => {
  it("shows a known crop in the current language", () => {
    expect(cropLabel("Wheat", "te", STRINGS)).toBe("గోధుమలు");
  });

  it("shows a custom crop exactly as typed", () => {
    expect(cropLabel("Ragi", "hi", STRINGS)).toBe("Ragi");
  });
});
