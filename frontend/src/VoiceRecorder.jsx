import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLang } from "./i18n/LanguageContext.jsx";

// Shorter presses are treated as accidental taps.
const MIN_RECORD_MS = 500;
// Recordings stop (and send) automatically: keeps uploads small on 2G.
export const MAX_RECORD_S = 30;
// Dragging this far left while holding cancels, like WhatsApp voice notes.
const CANCEL_SLIDE_PX = 80;

function getSupportedMime() {
  const types = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
  for (const type of types) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

function vibrate(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // not supported
  }
}

/**
 * Hold-to-talk mic (pointer: press and hold; keyboard: hold Space or
 * Enter; Escape cancels). Only records: the finished recording goes to
 * onRecorded(blob), and App sends it.
 *
 * While recording, a ring follows the live microphone level (so the farmer
 * can see their voice is being picked up) and a countdown ring shows the
 * time left. Sliding left and releasing discards the recording.
 *
 * Errors are reported as `errors.*` codes (micDenied, micMissing,
 * micFailed, tooShort).
 */
export default function VoiceRecorder({
  size = "large",
  disabled = false,
  onStart,
  onRecorded,
  onError,
  onDiscard,
}) {
  const { t } = useLang();
  const [recording, setRecording] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(MAX_RECORD_S);

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const startTimeRef = useRef(0);
  const activeRef = useRef(false);
  const mimeRef = useRef("");
  const timersRef = useRef({ max: null, tick: null });
  const pointerRef = useRef({ id: null, startX: 0 });
  const cancellingRef = useRef(false);
  const levelRef = useRef(null);
  const meterRef = useRef({ ctx: null, raf: 0 });

  // Latest callbacks in a ref: the recording functions keep a stable
  // identity, so window listeners are registered exactly once.
  const cb = useRef({});
  cb.current = { onStart, onRecorded, onError, onDiscard };

  const releaseStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const stopMeter = () => {
    const meter = meterRef.current;
    cancelAnimationFrame(meter.raf);
    meter.ctx?.close().catch(() => {});
    meterRef.current = { ctx: null, raf: 0 };
  };

  // Drive the level ring from the microphone (RMS of the waveform). Writes
  // a CSS variable directly, so React does not re-render 60 times a second.
  const startMeter = (stream) => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const loop = () => {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const s of samples) sum += ((s - 128) / 128) ** 2;
        const level = Math.min(1, Math.sqrt(sum / samples.length) * 5);
        levelRef.current?.style.setProperty("--level", level.toFixed(3));
        meterRef.current.raf = requestAnimationFrame(loop);
      };
      meterRef.current = { ctx, raf: requestAnimationFrame(loop) };
    } catch {
      // Level ring is a nicety: recording works without it.
    }
  };

  const setCancel = (value) => {
    if (cancellingRef.current === value) return;
    cancellingRef.current = value;
    setCancelling(value);
  };

  const finish = useCallback((send) => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTimeout(timersRef.current.max);
    clearInterval(timersRef.current.tick);
    stopMeter();
    setRecording(false);
    setCancel(false);
    pointerRef.current.id = null;
    vibrate(20);

    const recorder = recorderRef.current;
    const elapsed = Date.now() - startTimeRef.current;
    const discard = () => {
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.stop();
      }
      chunksRef.current = [];
      releaseStream();
    };

    if (!send) {
      discard();
      cb.current.onDiscard?.();
      return;
    }
    if (elapsed < MIN_RECORD_MS) {
      discard();
      cb.current.onError("tooShort");
      return;
    }
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = () => {
        releaseStream();
        const blob = new Blob(chunksRef.current, { type: mimeRef.current || "audio/webm" });
        chunksRef.current = [];
        if (blob.size > 0) cb.current.onRecorded(blob);
        else cb.current.onError("micFailed");
      };
      recorder.stop();
    }
  }, []);

  const start = useCallback(async () => {
    if (activeRef.current || disabled) return;
    activeRef.current = true;
    startTimeRef.current = Date.now();
    chunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Released while the permission prompt was open: don't record.
      if (!activeRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      mimeRef.current = getSupportedMime();
      const recorder = new MediaRecorder(stream, mimeRef.current ? { mimeType: mimeRef.current } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      // 250 ms timeslice: chunks arrive during recording, not only at stop.
      recorder.start(250);
      startTimeRef.current = Date.now();

      setSecondsLeft(MAX_RECORD_S);
      timersRef.current.tick = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
      timersRef.current.max = setTimeout(() => finish(true), MAX_RECORD_S * 1000);
      startMeter(stream);
      setRecording(true);
      vibrate(35);
      cb.current.onStart?.();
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
  }, [disabled, finish]);

  // Pointer moves/releases are tracked on the window: the finger may slide
  // off the button (that is how slide-to-cancel works).
  useEffect(() => {
    const onMove = (e) => {
      if (!activeRef.current || pointerRef.current.id !== e.pointerId) return;
      setCancel(pointerRef.current.startX - e.clientX > CANCEL_SLIDE_PX);
    };
    const onUp = (e) => {
      if (pointerRef.current.id === null || pointerRef.current.id !== e.pointerId) return;
      pointerRef.current.id = null;
      finish(!cancellingRef.current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [finish]);

  // Unmount: never leave the microphone open.
  useEffect(() => () => {
    clearTimeout(timersRef.current.max);
    clearInterval(timersRef.current.tick);
    stopMeter();
    releaseStream();
  }, []);

  const onPointerDown = (e) => {
    e.preventDefault();
    // Ignore a second pointer (touch + mouse coalescing) or an active session.
    if (activeRef.current || pointerRef.current.id !== null) return;
    pointerRef.current = { id: e.pointerId, startX: e.clientX };
    start();
  };

  const isTalkKey = (e) => e.key === " " || e.key === "Enter";
  const onKeyDown = (e) => {
    if (e.key === "Escape" && activeRef.current) {
      e.preventDefault();
      finish(false);
      return;
    }
    if (!isTalkKey(e)) return;
    e.preventDefault();
    if (!e.repeat) start();
  };
  const onKeyUp = (e) => {
    if (!isTalkKey(e)) return;
    e.preventDefault();
    finish(true);
  };

  const large = size === "large";
  const buttonSize = large ? "w-36 h-36 min-[380px]:w-40 min-[380px]:h-40 short:w-28 short:h-28" : "w-20 h-20";

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex items-center justify-center">
        {recording && (
          <>
            <span ref={levelRef} className="mic-level-ring absolute inset-0 rounded-full bg-accent" aria-hidden="true" />
            <svg className="countdown-ring absolute -inset-2.5 w-[calc(100%+1.25rem)] h-[calc(100%+1.25rem)]" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="48" className="countdown-track" />
              <circle cx="50" cy="50" r="48" className="countdown-progress" style={{ animationDuration: `${MAX_RECORD_S}s` }} />
            </svg>
          </>
        )}
        <button
          type="button"
          id="mic-record-button"
          disabled={disabled}
          onPointerDown={onPointerDown}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onBlur={() => finish(true)}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          aria-label={recording ? t("ask.micRecording") : t("ask.micHold")}
          aria-pressed={recording}
          className={`
            relative ${buttonSize} rounded-full flex items-center justify-center
            select-none touch-none cursor-pointer transition-all duration-300 ease-out
            disabled:opacity-50 disabled:cursor-not-allowed
            focus:outline-none focus-visible:ring-4 focus-visible:ring-primary focus-visible:ring-offset-4
            ${cancelling ? "bg-red-100 border-4 border-red-700 scale-90" : recording
              ? "bg-accent border-4 border-primary scale-95"
              : "bg-accent mic-glow hover:scale-105 active:scale-95 border-4 border-transparent"}
          `}
        >
          {cancelling ? (
            <svg className={`${large ? "w-12 h-12" : "w-8 h-8"} text-red-800`} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          ) : (
            <svg className={`${large ? "w-14 h-14" : "w-9 h-9"} text-primary`} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
              <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
            </svg>
          )}
        </button>
      </div>

      {recording && (
        <p className={`mt-4 text-sm font-semibold text-center ${cancelling ? "text-red-800" : "text-text/70"}`}>
          {cancelling ? t("ask.releaseCancel") : `← ${t("ask.slideCancel")}`}
          <span className="mx-2" aria-hidden="true">·</span>
          <span className="tabular-nums">{t("ask.secondsLeft").replace("{n}", String(secondsLeft))}</span>
        </p>
      )}
    </div>
  );
}
