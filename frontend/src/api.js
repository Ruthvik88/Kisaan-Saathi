/**
 * Single place for backend access: base URL, timeouts, cancellation and
 * error codes. Every failure becomes an ApiError whose `code` is one of the
 * keys under `errors.*` in the i18n tables, so the UI can always show the
 * farmer a message in their own language (never raw server/English text).
 */

export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

// /ask runs speech-to-text + AI + speech, and the free Render instance can
// take ~50 s to wake up, so it gets a long budget. Screens' GETs are quick.
export const ASK_TIMEOUT_MS = 90_000;
export const GET_TIMEOUT_MS = 20_000;

export class ApiError extends Error {
  constructor(code, status = 0) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

/** Map an HTTP error status + parsed JSON body to an `errors.*` key. */
export function errorCodeFromResponse(status, body) {
  const serverCode =
    (body && typeof body.detail === "object" && body.detail?.code) || body?.code || null;
  if (status === 429 || serverCode === "rate_limited") return "rateLimited";
  if (status === 413 || serverCode === "audio_too_large") return "tooLarge";
  return "server";
}

/**
 * fetch() with a timeout and an optional caller AbortSignal.
 * Rejects with ApiError("timeout" | "cancelled" | "network").
 */
export async function fetchWithTimeout(url, options = {}) {
  const { timeoutMs = GET_TIMEOUT_MS, signal, fetchImpl = fetch, ...init } = options;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onCallerAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onCallerAbort, { once: true });
  }
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) throw new ApiError("timeout");
    if (signal?.aborted || err?.name === "AbortError") throw new ApiError("cancelled");
    throw new ApiError("network");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onCallerAbort);
  }
}

/**
 * POST /ask. Resolves with the answer audio + turn metadata, or rejects
 * with an ApiError.
 */
export async function askQuestion(formData, { signal, fetchImpl, timeoutMs = ASK_TIMEOUT_MS } = {}) {
  const response = await fetchWithTimeout(`${API_URL}/ask`, {
    method: "POST",
    body: formData,
    signal,
    fetchImpl,
    timeoutMs,
  });

  if (!response.ok) {
    let body = null;
    try {
      body = await response.json();
    } catch {
      // not JSON
    }
    throw new ApiError(errorCodeFromResponse(response.status, body), response.status);
  }

  const audioBlob = await response.blob();
  return {
    audioBlob,
    transcriptB64: response.headers.get("X-Transcript") || "",
    answerB64: response.headers.get("X-Answer") || "",
    turnType: response.headers.get("X-Turn-Type") || "answer",
    clarifyReason: response.headers.get("X-Clarify-Reason") || "",
    recordHistory: response.headers.get("X-Record-History") !== "0",
  };
}
