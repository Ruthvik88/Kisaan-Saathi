import { describe, expect, it } from "vitest";
import {
  API_URL, ApiError, askV2, errorCodeFromResponse, fetchAnswerAudio, fetchWithTimeout,
} from "./api.js";

// A fetch stand-in that never resolves on its own: it only settles when its
// AbortSignal fires, exactly like a real hung request.
function hangingFetch(_url, init = {}) {
  return new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      reject(err);
    });
  });
}

function audioResponse(headers = {}, status = 200) {
  return new Response(new Blob(["mp3-bytes"], { type: "audio/mpeg" }), { status, headers });
}

function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("errorCodeFromResponse", () => {
  it("maps the server's audio_too_large code to tooLarge", () => {
    expect(errorCodeFromResponse(413, { detail: { code: "audio_too_large" } })).toBe("tooLarge");
  });

  it("maps a 429 to rateLimited", () => {
    expect(errorCodeFromResponse(429, { detail: "Too many requests", code: "rate_limited" })).toBe("rateLimited");
    expect(errorCodeFromResponse(429, null)).toBe("rateLimited");
  });

  it("maps an over-long typed question to tooLong", () => {
    expect(errorCodeFromResponse(400, { detail: { code: "question_too_long" } })).toBe("tooLong");
  });

  it("maps upstream failures and unknown bodies to server", () => {
    expect(errorCodeFromResponse(502, { detail: { code: "stt_failed" } })).toBe("server");
    expect(errorCodeFromResponse(500, null)).toBe("server");
    expect(errorCodeFromResponse(502, { detail: "Some English text" })).toBe("server");
  });
});

describe("fetchWithTimeout", () => {
  it("rejects with a timeout code when the request hangs", async () => {
    const err = await fetchWithTimeout("/x", { timeoutMs: 20, fetchImpl: hangingFetch }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("timeout");
  });

  it("rejects with a cancelled code when the caller aborts", async () => {
    const controller = new AbortController();
    const pending = fetchWithTimeout("/x", {
      timeoutMs: 5000, signal: controller.signal, fetchImpl: hangingFetch,
    }).catch((e) => e);
    controller.abort();
    const err = await pending;
    expect(err.code).toBe("cancelled");
  });

  it("rejects with a network code when the server cannot be reached", async () => {
    const offline = () => Promise.reject(new TypeError("Failed to fetch"));
    const err = await fetchWithTimeout("/x", { timeoutMs: 5000, fetchImpl: offline }).catch((e) => e);
    expect(err.code).toBe("network");
  });
});

describe("askV2", () => {
  const body = {
    transcript: "गेहूं कब बोएं?",
    answer: "नवंबर में।",
    turn_type: "clarify",
    clarify_reason: "ambiguous",
    record_history: true,
    audio_url: "/v2/audio/abc",
  };

  it("returns the answer text and an absolute audio URL", async () => {
    const out = await askV2(new FormData(), { fetchImpl: async () => jsonResponse(body, 200) });
    expect(out).toEqual({
      transcript: "गेहूं कब बोएं?",
      answer: "नवंबर में।",
      turnType: "clarify",
      clarifyReason: "ambiguous",
      recordHistory: true,
      audioUrl: `${API_URL}/v2/audio/abc`,
    });
  });

  it("posts to /v2/ask", async () => {
    let seenUrl = "";
    const fetchImpl = async (url) => { seenUrl = url; return jsonResponse(body, 200); };
    await askV2(new FormData(), { fetchImpl });
    expect(seenUrl).toBe(`${API_URL}/v2/ask`);
  });

  it("treats a reply without answer text as a server error", async () => {
    const err = await askV2(new FormData(), {
      fetchImpl: async () => jsonResponse({ ...body, answer: "" }, 200),
    }).catch((e) => e);
    expect(err.code).toBe("server");
  });

  it("throws an ApiError with a localizable code on server errors", async () => {
    const fetchImpl = async () => jsonResponse({ detail: { code: "llm_failed", message: "x" } }, 502);
    const err = await askV2(new FormData(), { fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("server");
  });
});

describe("fetchAnswerAudio", () => {
  it("returns the MP3 blob", async () => {
    const blob = await fetchAnswerAudio("/a", { fetchImpl: async () => audioResponse() });
    expect(blob.size).toBeGreaterThan(0);
  });

  it("rejects with a voice code when speech failed on the server", async () => {
    const fetchImpl = async () => jsonResponse({ detail: { code: "tts_failed" } }, 502);
    const err = await fetchAnswerAudio("/a", { fetchImpl }).catch((e) => e);
    expect(err.code).toBe("voice");
  });
});
