import React, { useRef, useCallback, useEffect } from "react";
import { askQuestion } from "./api.js";
import { useLang } from "./i18n/LanguageContext.jsx";

// Shorter presses are treated as accidental taps.
const MIN_RECORD_MS = 500;
// Long recordings stop automatically: keeps uploads small on slow networks.
const MAX_RECORD_MS = 60_000;

function getSupportedMime() {
  const types = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
  for (const t of types) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

/** Add the saved My Farm profile + location (server ignores invalid values). */
function appendFarmContext(formData) {
  try {
    const farmRaw = localStorage.getItem("ks_farm");
    if (farmRaw) formData.append("farm_profile", farmRaw);
    const locRaw = localStorage.getItem("ks_location");
    if (locRaw) {
      const loc = JSON.parse(locRaw);
      if (typeof loc?.lat === "number" && typeof loc?.lon === "number") {
        formData.append("lat", String(loc.lat));
        formData.append("lon", String(loc.lon));
      }
    }
  } catch {
    // storage unavailable — ask works without farm context
  }
}

/**
 * Hold-to-talk mic button (pointer: press and hold; keyboard: hold Space or
 * Enter). Uploads the recording to /ask and reports back through callbacks.
 * Errors are reported as `errors.*` codes so App can show them in the
 * farmer's language. onProcessing(cancel) hands App a function that aborts
 * the in-flight request.
 */
export default function VoiceRecorder({
  lang,
  history = [],
  clarifyCount = 0,
  isRecording,
  onRecordingStart,
  onRecordingStop,
  onProcessing,
  onResult,
  onError,
  onCancelled,
}) {
  const { t } = useLang();
  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const startTimeRef = useRef(null);
  const activeRef = useRef(false);
  const mimeTypeRef = useRef("");
  const maxTimerRef = useRef(null);
  const activePointerIdRef = useRef(null);

  // Latest props in refs, so the recording callbacks below keep a stable
  // identity and the window-level listeners are registered exactly once.
  const cb = useRef({});
  cb.current = { onRecordingStart, onRecordingStop, onProcessing, onResult, onError, onCancelled };
  const requestRef = useRef({ lang, history, clarifyCount });
  requestRef.current = { lang, history, clarifyCount };

  const uploadAudio = useCallback(async (audioBlob) => {
    const controller = new AbortController();
    cb.current.onProcessing(() => controller.abort());

    const { lang: l, history: h, clarifyCount: c } = requestRef.current;
    const formData = new FormData();
    formData.append("audio", audioBlob, "question.webm");
    formData.append("lang", l);
    formData.append("history", JSON.stringify(h || []));
    formData.append("clarify_count", String(c ?? 0));
    appendFarmContext(formData);

    try {
      const res = await askQuestion(formData, { signal: controller.signal });
      const audioUrl = URL.createObjectURL(res.audioBlob);
      cb.current.onResult({
        audioUrl,
        transcriptB64: res.transcriptB64,
        answerB64: res.answerB64,
        turnType: res.turnType,
        clarifyReason: res.clarifyReason,
        recordHistory: res.recordHistory,
      });
    } catch (err) {
      const code = err?.code || "server";
      if (code === "cancelled") cb.current.onCancelled?.();
      else cb.current.onError(code);
    }
  }, []);

  const releaseStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  // The ONE place recorder.onstop is handled: build the blob and upload it.
  const finalizeRecording = useCallback(() => {
    releaseStream();
    if (chunksRef.current.length > 0) {
      const audioBlob = new Blob(chunksRef.current, { type: mimeTypeRef.current || "audio/webm" });
      chunksRef.current = [];
      if (audioBlob.size > 0) uploadAudio(audioBlob);
    }
  }, [uploadAudio]);

  const stopRecording = useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTimeout(maxTimerRef.current);

    const elapsed = startTimeRef.current ? Date.now() - startTimeRef.current : Infinity;
    const recorder = mediaRecorderRef.current;

    if (elapsed < MIN_RECORD_MS) {
      // Too short to be a real question: discard it.
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.stop();
      }
      chunksRef.current = [];
      releaseStream();
      cb.current.onRecordingStop?.();
      cb.current.onError("tooShort");
      return;
    }

    if (recorder && recorder.state !== "inactive") recorder.stop(); // -> finalizeRecording
    cb.current.onRecordingStop?.();
  }, []);

  const startRecording = useCallback(async () => {
    if (activeRef.current) return;
    activeRef.current = true;
    startTimeRef.current = Date.now();
    chunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Released while the permission prompt was open: don't record.
      if (!activeRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      streamRef.current = stream;

      const mimeType = getSupportedMime();
      mimeTypeRef.current = mimeType;
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = finalizeRecording;
      // 250 ms timeslice: chunks arrive during recording, not only at stop.
      recorder.start(250);
      maxTimerRef.current = setTimeout(stopRecording, MAX_RECORD_MS);
      cb.current.onRecordingStart();
    } catch (err) {
      activeRef.current = false;
      releaseStream();
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        cb.current.onError("micDenied");
      } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
        cb.current.onError("micMissing");
      } else {
        cb.current.onError("micFailed");
      }
    }
  }, [finalizeRecording, stopRecording]);

  // Release anywhere on the page ends the recording (finger may slide off).
  useEffect(() => {
    const handleUp = () => {
      activePointerIdRef.current = null;
      if (activeRef.current) stopRecording();
    };
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    return () => {
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
    };
  }, [stopRecording]);

  // Unmount: never leave the microphone open.
  useEffect(() => () => {
    clearTimeout(maxTimerRef.current);
    releaseStream();
  }, []);

  const onPointerDown = (e) => {
    e.preventDefault();
    // Ignore a second pointer (touch + mouse coalescing) or an active session.
    if (activeRef.current || activePointerIdRef.current !== null) return;
    activePointerIdRef.current = e.pointerId;
    startRecording();
  };

  const isTalkKey = (e) => e.key === " " || e.key === "Enter";
  const onKeyDown = (e) => {
    if (!isTalkKey(e)) return;
    e.preventDefault();
    if (!e.repeat) startRecording();
  };
  const onKeyUp = (e) => {
    if (!isTalkKey(e)) return;
    e.preventDefault();
    stopRecording();
  };

  return (
    <button
      type="button"
      id="mic-record-button"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={stopRecording}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      aria-label={isRecording ? t("ask.micRecording") : t("ask.micHold")}
      aria-pressed={Boolean(isRecording)}
      className={`
        w-44 h-44 sm:w-48 sm:h-48 rounded-full flex items-center justify-center
        select-none touch-none cursor-pointer transition-all duration-300 ease-out
        focus:outline-none focus-visible:ring-4 focus-visible:ring-primary focus-visible:ring-offset-4
        ${isRecording
          ? "bg-accent border-4 border-primary mic-glow-recording scale-95"
          : "bg-accent mic-glow hover:scale-105 active:scale-95 border-4 border-transparent"
        }
      `}
    >
      <svg className="w-16 h-16 text-primary" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
        <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
      </svg>
    </button>
  );
}
