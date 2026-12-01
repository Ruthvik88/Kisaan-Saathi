import { describe, expect, it } from "vitest";
import { ApiError, askQuestion, errorCodeFromResponse, fetchWithTimeout } from "./api.js";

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

describe("askQuestion", () => {
  it("returns the audio and decoded turn metadata", async () => {
    const fetchImpl = async () => audioResponse({
      "X-Transcript": "dHJhbnNjcmlwdA==",
      "X-Answer": "YW5zd2Vy",
      "X-Turn-Type": "clarify",
      "X-Clarify-Reason": "ambiguous",
    });
    const out = await askQuestion(new FormData(), { fetchImpl });
    expect(out.transcriptB64).toBe("dHJhbnNjcmlwdA==");
    expect(out.answerB64).toBe("YW5zd2Vy");
    expect(out.turnType).toBe("clarify");
    expect(out.clarifyReason).toBe("ambiguous");
    expect(out.recordHistory).toBe(true);
    expect(out.audioBlob.size).toBeGreaterThan(0);
  });

  it("marks turns the server says must not enter history", async () => {
    const fetchImpl = async () => audioResponse({ "X-Turn-Type": "answer", "X-Record-History": "0" });
    const out = await askQuestion(new FormData(), { fetchImpl });
    expect(out.recordHistory).toBe(false);
  });

  it("throws an ApiError with a localizable code on server errors", async () => {
    const fetchImpl = async () => jsonResponse({ detail: { code: "llm_failed", message: "x" } }, 502);
    const err = await askQuestion(new FormData(), { fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("server");
  });
});
