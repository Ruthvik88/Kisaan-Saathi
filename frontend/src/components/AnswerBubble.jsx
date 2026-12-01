import React, { useEffect, useMemo, useState } from "react";
import AudioPlayer from "../AudioPlayer.jsx";
import { fetchAnswerAudio } from "../api.js";
import { emphasizeNumbers, sentenceAt, splitSentences } from "../answerText.js";
import { useLang } from "../i18n/LanguageContext.jsx";

// Answer audio by turn id, kept while the turn is in the thread: switching
// tabs remounts the thread, and the server forgets audio after 10 minutes.
const audioCache = new Map();

/** Drop cached audio for turns no longer in the thread. */
export function pruneAudioCache(keepIds) {
  const keep = new Set(keepIds);
  for (const [id, url] of audioCache) {
    if (!keep.has(id)) {
      URL.revokeObjectURL(url);
      audioCache.delete(id);
    }
  }
}

/** The farmer's question, right-aligned like a sent message. */
export function QuestionBubble({ text }) {
  const { t } = useLang();
  return (
    <div className="flex justify-end fade-in">
      <div className="max-w-[85%] bg-primary text-white rounded-3xl rounded-br-lg px-4 py-3">
        <p className="sr-only">{t("response.youAsked")}</p>
        <p className="text-lg leading-snug">{text || "…"}</p>
      </div>
    </div>
  );
}

function Emphasized({ text }) {
  return emphasizeNumbers(text).map((part, i) =>
    part.num ? (
      <strong key={i} className="font-extrabold text-primary whitespace-nowrap">{part.text}</strong>
    ) : (
      <React.Fragment key={i}>{part.text}</React.Fragment>
    )
  );
}

/**
 * One assistant turn: the answer text shows at once; its speech is fetched
 * from the server meanwhile and plays when ready if `autoPlay` (only a
 * brand-new answer, once). While it plays, the spoken sentence is
 * highlighted.
 */
export default function AnswerBubble({ turn, autoPlay }) {
  const { t } = useLang();
  const [audio, setAudio] = useState(() =>
    audioCache.has(turn.id) ? { state: "ready", url: audioCache.get(turn.id) } : { state: "loading", url: "" }
  );
  const [progress, setProgress] = useState(null);
  const sentences = useMemo(() => splitSentences(turn.answer), [turn.answer]);
  const speaking = sentenceAt(sentences, progress);
  const isClarify = turn.turnType === "clarify";

  useEffect(() => {
    if (audioCache.has(turn.id)) return undefined;
    const controller = new AbortController();
    fetchAnswerAudio(turn.audioUrl, { signal: controller.signal })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        audioCache.set(turn.id, url);
        setAudio({ state: "ready", url });
      })
      .catch((err) => {
        if (err?.code !== "cancelled") setAudio({ state: "failed", url: "" });
      });
    return () => controller.abort();
  }, [turn.id, turn.audioUrl]);

  return (
    <div className="flex justify-start fade-in">
      <div className="max-w-[92%] bg-white rounded-3xl rounded-bl-lg px-4 py-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-bold text-primary mb-2">
          <span aria-hidden="true">🌾</span>
          <span>{isClarify ? t("ask.asksLabel") : t("response.says")}</span>
        </p>

        <p className="text-xl leading-relaxed text-text">
          {sentences.map((sentence, i) => (
            <span
              key={i}
              className={`rounded transition-colors duration-300 ${i === speaking ? "bg-accent/40" : ""}`}
            >
              <Emphasized text={sentence} />
              {i < sentences.length - 1 ? " " : ""}
            </span>
          ))}
        </p>

        <div className="mt-3">
          {audio.state === "loading" && (
            <p className="flex items-center gap-2 text-sm font-semibold text-text/70" role="status">
              <span className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" aria-hidden="true" />
              {t("ask.stageVoice")}
            </p>
          )}
          {audio.state === "failed" && (
            <p className="text-sm font-semibold text-red-800" role="status">{t("ask.voiceFailed")}</p>
          )}
          {audio.state === "ready" && (
            <AudioPlayer audioUrl={audio.url} autoPlay={autoPlay} compact onProgress={setProgress} />
          )}
        </div>

        {isClarify && (
          <p className="text-sm text-text/70 font-medium mt-3">{t("ask.answerHint")}</p>
        )}
      </div>
    </div>
  );
}
