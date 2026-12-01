import React, { useEffect, useRef, useState } from "react";
import { useLang } from "./i18n/LanguageContext.jsx";

const SEEK_STEP_S = 5;

/**
 * Audio player with play/pause, progress bar, and time labels.
 * Auto-plays when audioUrl changes (safe: always follows a user gesture),
 * unless autoPlay is false. The progress bar is a keyboard slider
 * (←/→ seek 5 s, Home/End).
 *
 * compact: one-row layout for the answer thread.
 * onProgress(fraction | null): playback position while playing, null when
 * paused or finished (drives the follow-along sentence highlight).
 */
export default function AudioPlayer({ audioUrl, autoPlay = true, compact = false, onProgress }) {
  const { t } = useLang();
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loading, setLoading] = useState(true);
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;

  // autoPlay is read only when a new audioUrl arrives: turning it off later
  // must not stop audio that is already playing.
  const autoPlayRef = useRef(autoPlay);
  autoPlayRef.current = autoPlay;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audioUrl || !audio) return undefined;
    setLoading(true);
    audio.src = audioUrl;
    if (autoPlayRef.current) {
      audio
        .play()
        .then(() => { setPlaying(true); setLoading(false); })
        .catch(() => { setPlaying(false); setLoading(false); });
    } else {
      setLoading(false);
    }
    return () => audio.pause();
  }, [audioUrl]);

  useEffect(() => {
    if (!playing) progressRef.current?.(null);
  }, [playing]);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const onTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio) return;
    setCurrentTime(audio.currentTime);
    if (!audio.paused && audio.duration) progressRef.current?.(audio.currentTime / audio.duration);
  };

  const onLoaded = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration);
      setLoading(false);
    }
  };

  const onEnded = () => { setPlaying(false); setCurrentTime(0); };

  const seekToTime = (s) => {
    if (!audioRef.current || !duration) return;
    const clamped = Math.max(0, Math.min(duration, s));
    audioRef.current.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const seekByPointer = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    seekToTime(((e.clientX - rect.left) / rect.width) * duration);
  };

  const seekByKey = (e) => {
    const moves = {
      ArrowRight: currentTime + SEEK_STEP_S,
      ArrowUp: currentTime + SEEK_STEP_S,
      ArrowLeft: currentTime - SEEK_STEP_S,
      ArrowDown: currentTime - SEEK_STEP_S,
      Home: 0,
      End: duration,
    };
    if (e.key in moves) {
      e.preventDefault();
      seekToTime(moves[e.key]);
    }
  };

  const fmt = (s) => {
    const safe = Number.isFinite(s) ? s : 0;
    const m = Math.floor(safe / 60);
    const ss = Math.floor(safe % 60);
    return `${m}:${ss.toString().padStart(2, "0")}`;
  };

  const pct = duration > 0 ? (currentTime / duration) * 100 : 0;

  const button = (
    <button
      type="button"
      onClick={toggle}
      disabled={loading}
      aria-label={playing ? t("ask.pause") : t("ask.play")}
      className={`${compact ? "w-12 h-12" : "w-16 h-16"} shrink-0 rounded-full bg-accent flex items-center justify-center
                 shadow-md hover:shadow-lg active:scale-95 transition-all duration-200
                 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary`}
    >
      {loading ? (
        <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" aria-hidden="true" />
      ) : playing ? (
        <svg className="w-6 h-6 text-primary" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="6" y="4" width="4" height="16" rx="1" />
          <rect x="14" y="4" width="4" height="16" rx="1" />
        </svg>
      ) : (
        <svg className="w-6 h-6 text-primary ml-0.5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 5v14l11-7z" />
        </svg>
      )}
    </button>
  );

  const slider = (
    <div
      role="slider"
      tabIndex={duration > 0 ? 0 : -1}
      aria-label={t("ask.progress")}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration || 0)}
      aria-valuenow={Math.round(currentTime)}
      aria-valuetext={`${fmt(currentTime)} / ${fmt(duration)}`}
      onClick={seekByPointer}
      onKeyDown={seekByKey}
      className="py-2 cursor-pointer rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );

  const audio = (
    <audio ref={audioRef} onTimeUpdate={onTimeUpdate} onLoadedMetadata={onLoaded} onEnded={onEnded} />
  );

  if (compact) {
    return (
      <div className="flex items-center gap-3">
        {audio}
        {button}
        <div className="flex-1 min-w-0">
          {slider}
          <div className="flex justify-between text-xs text-text/70 font-medium" aria-hidden="true">
            <span>{fmt(currentTime)}</span>
            <span>{fmt(duration)}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm fade-in">
      {audio}
      <div className="flex justify-center mb-5">{button}</div>
      <div className="mb-1">{slider}</div>
      <div className="flex justify-between text-xs text-text/70 font-medium" aria-hidden="true">
        <span>{fmt(currentTime)}</span>
        <span>{fmt(duration)}</span>
      </div>
    </div>
  );
}
