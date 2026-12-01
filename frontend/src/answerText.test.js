import { describe, expect, it } from "vitest";
import { emphasizeNumbers, sentenceAt, splitSentences } from "./answerText.js";

describe("splitSentences", () => {
  it("splits on full stops, question marks and the Devanagari danda", () => {
    expect(splitSentences("गेहूं नवंबर में बोएं। पानी दें! ठीक है?")).toEqual([
      "गेहूं नवंबर में बोएं।", "पानी दें!", "ठीक है?",
    ]);
  });

  it("does not split decimal numbers", () => {
    expect(splitSentences("Use 2.5 kg. Then water.")).toEqual(["Use 2.5 kg.", "Then water."]);
  });

  it("returns one sentence for text without punctuation", () => {
    expect(splitSentences("  hello there ")).toEqual(["hello there"]);
  });
});

describe("sentenceAt", () => {
  const sentences = ["aaaa", "bbbbbbbb", "cccc"]; // 4 + 8 + 4 chars

  it("maps playback progress to the sentence being spoken", () => {
    expect(sentenceAt(sentences, 0)).toBe(0);
    expect(sentenceAt(sentences, 0.3)).toBe(1);
    expect(sentenceAt(sentences, 0.9)).toBe(2);
    expect(sentenceAt(sentences, 1)).toBe(2);
  });

  it("returns -1 when nothing is playing", () => {
    expect(sentenceAt(sentences, null)).toBe(-1);
    expect(sentenceAt([], 0.5)).toBe(-1);
  });
});

describe("emphasizeNumbers", () => {
  it("marks prices, temperatures and percentages", () => {
    expect(emphasizeNumbers("MSP ₹2,441 है, तापमान 31°C और बारिश 70% है।")).toEqual([
      { text: "MSP ", num: false },
      { text: "₹2,441", num: true },
      { text: " है, तापमान ", num: false },
      { text: "31°C", num: true },
      { text: " और बारिश ", num: false },
      { text: "70%", num: true },
      { text: " है।", num: false },
    ]);
  });

  it("returns plain text untouched", () => {
    expect(emphasizeNumbers("नमस्ते")).toEqual([{ text: "नमस्ते", num: false }]);
  });
});
