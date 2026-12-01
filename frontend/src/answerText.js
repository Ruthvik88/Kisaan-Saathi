/**
 * Helpers for showing a spoken answer as text: sentence splitting for the
 * follow-along highlight, and emphasis for the numbers farmers act on
 * (prices, temperatures, percentages).
 */

// End of sentence: . ! ? or the Devanagari danda (।, ॥), followed by space.
// "2.5" has no space after the dot, so decimals are never split.
const SENTENCE_END = /(?<=[.!?।॥])\s+/;

export function splitSentences(text) {
  return (text || "")
    .trim()
    .split(SENTENCE_END)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Which sentence is being spoken at `fraction` (0..1) of the audio.
 * gTTS gives no word timings, so this assumes speech time is proportional
 * to text length: good enough to follow along, not exact.
 */
export function sentenceAt(sentences, fraction) {
  if (fraction == null || !sentences.length) return -1;
  const total = sentences.reduce((n, s) => n + s.length, 0);
  const target = Math.max(0, Math.min(1, fraction)) * total;
  let cumulative = 0;
  for (let i = 0; i < sentences.length; i++) {
    cumulative += sentences[i].length;
    if (cumulative > target) return i;
  }
  return sentences.length - 1;
}

// ₹2,441 | 2.5 | 31°C | 70% | 12 mm | 15 km/h. A trailing comma is not
// part of the number ("₹2,441, and").
const NUMBER = /₹\s?\d(?:[\d,]*\d)?(?:\.\d+)?|\d(?:[\d,]*\d)?(?:\.\d+)?(?:\s?(?:°C|°|%|mm|km\/h))?/g;

export function emphasizeNumbers(text) {
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(NUMBER)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index), num: false });
    parts.push({ text: match[0], num: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), num: false });
  return parts;
}
