/**
 * Single place for backend access: base URL, timeouts, cancellation and
 * error codes. Every failure becomes an ApiError whose `code` is one of the
 * keys under `errors.*` in the i18n tables, so the UI can always show the
 * farmer a message in their own language (never raw server/English text).
 */

export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

// /v2/ask runs speech-to-text + AI, and the free Render instance can take
// ~50 s to wake up, so it gets a long budget. Screens' GETs are quick.
export const ASK_TIMEOUT_MS = 90_000;
// The answer's speech is generated while the text is shown; allow for it.
export const AUDIO_TIMEOUT_MS = 60_000;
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
  if (serverCode === "question_too_long") return "tooLong";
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

async function errorFrom(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    // not JSON
  }
  return new ApiError(errorCodeFromResponse(response.status, body), response.status);
}

/**
 * POST /v2/ask: the answer TEXT, as soon as it is ready. The speech is
 * fetched separately from `audioUrl` (see fetchAnswerAudio).
 * formData carries `audio` (recording) or `question` (typed text).
 */
export async function askV2(formData, { signal, fetchImpl, timeoutMs = ASK_TIMEOUT_MS } = {}) {
  const response = await fetchWithTimeout(`${API_URL}/v2/ask`, {
    method: "POST",
    body: formData,
    signal,
    fetchImpl,
    timeoutMs,
  });
  if (!response.ok) throw await errorFrom(response);

  let body;
  try {
    body = await response.json();
  } catch {
    throw new ApiError("server", response.status);
  }
  if (!body || typeof body.answer !== "string" || !body.answer.trim()) {
    throw new ApiError("server", response.status);
  }
  return {
    transcript: body.transcript || "",
    answer: body.answer,
    turnType: body.turn_type === "clarify" ? "clarify" : "answer",
    clarifyReason: body.clarify_reason || "",
    recordHistory: body.record_history !== false,
    audioUrl: `${API_URL}${body.audio_url}`,
  };
}

/** GET an answer's MP3. Any failure rejects with ApiError("voice"). */
export async function fetchAnswerAudio(url, { signal, fetchImpl, timeoutMs = AUDIO_TIMEOUT_MS } = {}) {
  let response;
  try {
    response = await fetchWithTimeout(url, { signal, fetchImpl, timeoutMs });
  } catch (err) {
    if (err?.code === "cancelled") throw err;
    throw new ApiError("voice");
  }
  if (!response.ok) throw new ApiError("voice", response.status);
  return response.blob();
}
