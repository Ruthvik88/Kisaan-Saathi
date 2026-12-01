import React, { useEffect, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { LANGUAGES } from "./LanguagePicker.jsx";
import VoiceRecorder from "./VoiceRecorder.jsx";
import AnswerBubble, { QuestionBubble, pruneAudioCache } from "./components/AnswerBubble.jsx";
import BottomNav, { NAV_TABS } from "./components/BottomNav.jsx";
import HamburgerMenu, { HamburgerButton } from "./components/HamburgerMenu.jsx";
import TodayCard from "./components/TodayCard.jsx";
import WeatherScreen from "./screens/WeatherScreen.jsx";
import MandiPricesScreen from "./screens/MandiPricesScreen.jsx";
import MyFarmScreen from "./screens/MyFarmScreen.jsx";
import LanguageScreen from "./screens/LanguageScreen.jsx";
import HelpScreen from "./screens/HelpScreen.jsx";
import OfflineScreen from "./screens/OfflineScreen.jsx";
import { askV2 } from "./api.js";
import { conversationReducer, historyFor, initialConversation } from "./conversation.js";
import { useLang, hasStoredLang } from "./i18n/LanguageContext.jsx";

const SCREENS = ["ask", ...NAV_TABS.filter((id) => id !== "ask"), "language", "help", "offline"];

const prefersReducedMotion = () =>
  typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** Screen changes cross-fade where the browser supports View Transitions. */
function withTransition(update) {
  if (typeof document !== "undefined" && document.startViewTransition && !prefersReducedMotion()) {
    document.startViewTransition(() => flushSync(update));
  } else {
    update();
  }
}

/** Add the saved My Farm profile + location (server ignores invalid values). */
function appendFarmContext(formData) {
  try {
    const farmRaw = localStorage.getItem("ks_farm");
    if (farmRaw) formData.append("farm_profile", farmRaw);
    const loc = JSON.parse(localStorage.getItem("ks_location") || "null");
    if (typeof loc?.lat === "number" && typeof loc?.lon === "number") {
      formData.append("lat", String(loc.lat));
      formData.append("lon", String(loc.lon));
    }
  } catch {
    // storage unavailable: questions work without farm context
  }
}

const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

function ProcessingBubble({ waitSeconds, onCancel }) {
  const { t } = useLang();
  return (
    <div className="flex justify-start fade-in">
      <div className="max-w-[92%] bg-white rounded-3xl rounded-bl-lg px-4 py-4 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span>
          <p className="text-lg font-semibold text-text">{t("ask.stageUnderstanding")}</p>
        </div>
        <p className="text-sm text-text/70 mt-1">{t("ask.stageChecking")}</p>
        {waitSeconds >= 10 && (
          <p className="text-sm font-medium text-text/70 mt-2 fade-in">{t("ask.slow")}</p>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="mt-3 min-h-[44px] px-5 rounded-full bg-surface text-primary font-bold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {t("ask.cancel")}
        </button>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
   App: tabs (Ask · Weather · MSP · My Farm) + menu screens, no router.
   The Ask conversation lives in conversationReducer (conversation.js).
   ──────────────────────────────────────────────────────────── */
export default function App() {
  const { lang, t } = useLang();
  const [screen, setScreen] = useState(() => (hasStoredLang() ? "ask" : "language"));
  const [convo, dispatch] = useReducer(conversationReducer, initialConversation);
  const convoRef = useRef(convo);
  convoRef.current = convo;
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [installEvent, setInstallEvent] = useState(null);
  // Aborts the in-flight question (Cancel while waiting).
  const cancelRef = useRef(null);
  // The last question sent, so "Try again" resends it without re-recording.
  const lastRequestRef = useRef(null);
  // History-API depth for screen navigation (browser back -> Ask).
  const pushedRef = useRef(false);
  const preOfflineRef = useRef("ask");
  const screenRef = useRef(screen);
  screenRef.current = screen;
  // First launch: the language screen has no back button and no tab bar.
  const firstLaunchRef = useRef(!hasStoredLang());
  const threadEndRef = useRef(null);
  // The one answer allowed to auto-play: set when it arrives, cleared on
  // the next screen change, so returning to Ask never replays it.
  const [autoPlayId, setAutoPlayId] = useState(null);

  const langObj = LANGUAGES.find((l) => l.code === lang);
  const busy = convo.phase === "recording" || convo.phase === "processing";
  const empty = convo.turns.length === 0 && !convo.pending;

  // Seconds spent waiting for an answer (shows the "server waking up" hint).
  useEffect(() => {
    if (convo.phase !== "processing") {
      setWaitSeconds(0);
      return undefined;
    }
    const id = setInterval(() => setWaitSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [convo.phase]);

  useEffect(() => {
    pruneAudioCache(convo.turns.map((turn) => turn.id));
  }, [convo.turns]);

  useEffect(() => {
    if (screen !== "ask") setAutoPlayId(null);
  }, [screen]);

  // Keep the newest message in view.
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({
      block: "end",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [convo.turns.length, convo.pending, convo.phase]);

  // Capture the PWA install prompt (menu + help show "Install app" only then).
  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallEvent(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  // Browser/Android back button: back to Ask from any other screen.
  useEffect(() => {
    try {
      window.history.replaceState({ s: "ask" }, "");
    } catch {
      // ignore (non-browser env)
    }
    const onPop = (e) => {
      const next = SCREENS.includes(e?.state?.s) ? e.state.s : "ask";
      pushedRef.current = next !== "ask";
      setMenuOpen(false);
      withTransition(() => setScreen(next));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Device goes offline: show the offline screen.
  useEffect(() => {
    const onOffline = () => {
      preOfflineRef.current = screenRef.current;
      setMenuOpen(false);
      setScreen("offline");
    };
    window.addEventListener("offline", onOffline);
    return () => window.removeEventListener("offline", onOffline);
  }, []);

  const goHome = () => {
    setMenuOpen(false);
    if (pushedRef.current) {
      try {
        window.history.back();
        return;
      } catch {
        // fall through
      }
    }
    pushedRef.current = false;
    withTransition(() => setScreen("ask"));
  };

  // Tabs and menu screens. Ignored while recording or waiting for an answer.
  const goTo = (target) => {
    if (busy || target === screen) return;
    if (target === "ask") {
      goHome();
      return;
    }
    try {
      if (pushedRef.current) window.history.replaceState({ s: target }, "");
      else window.history.pushState({ s: target }, "");
      pushedRef.current = true;
    } catch {
      // ignore
    }
    setMenuOpen(false);
    withTransition(() => setScreen(target));
  };

  const doInstall = async () => {
    if (!installEvent) return;
    try {
      installEvent.prompt();
      await installEvent.userChoice;
    } catch {
      // ignore
    }
    setInstallEvent(null);
  };

  /** Send a recording or a typed question; the answer joins the thread. */
  const ask = async (request) => {
    const { turns, clarifyCount } = convoRef.current;
    lastRequestRef.current = request;
    const controller = new AbortController();
    cancelRef.current = () => controller.abort();
    dispatch({ type: "submit", question: request.question ?? null });

    const formData = new FormData();
    if (request.blob) formData.append("audio", request.blob, "question.webm");
    else formData.append("question", request.question);
    formData.append("lang", lang);
    formData.append("history", JSON.stringify(historyFor(turns)));
    formData.append("clarify_count", String(clarifyCount));
    appendFarmContext(formData);

    try {
      const data = await askV2(formData, { signal: controller.signal });
      lastRequestRef.current = null;
      const id = newId();
      setAutoPlayId(id);
      dispatch({ type: "answer", id, data });
    } catch (err) {
      const code = err?.code || "server";
      if (code !== "cancelled" && typeof navigator !== "undefined" && navigator.onLine === false) {
        dispatch({ type: "fail", code: "cancelled" });
        preOfflineRef.current = "ask";
        setScreen("offline");
        return;
      }
      dispatch({ type: "fail", code });
    } finally {
      cancelRef.current = null;
    }
  };

  const retry = () => {
    const request = lastRequestRef.current;
    if (request && !convo.errorCode.startsWith("mic")) ask(request);
    else dispatch({ type: "dismissError" });
  };

  const offlineRetrySuccess = () => {
    const prev = preOfflineRef.current;
    setScreen(SCREENS.includes(prev) && prev !== "offline" ? prev : "ask");
  };

  const examples = t("ask.examples");
  const showNav = !(screen === "language" && firstLaunchRef.current);
  const tab = NAV_TABS.includes(screen) ? screen : null;
  const liveText =
    convo.phase === "recording" ? t("ask.listening")
      : convo.phase === "processing" ? t("ask.stageUnderstanding") : "";

  return (
    <div className="min-h-screen w-full bg-background font-body">
      {/* Phone-width frame: screens scroll inside, the tab bar stays put. */}
      <div className="max-w-[430px] mx-auto h-[100dvh] relative bg-background shadow-xl border-x border-surface-dark/30 flex flex-col overflow-hidden">
        <div className="screen-view flex-1 min-h-0 flex flex-col">

          {/* ═══════ ASK ═══════ */}
          {screen === "ask" && (
            <div className="flex-1 min-h-0 flex flex-col">
              <header
                className="grid grid-cols-[1fr_auto_1fr] items-center px-4 pb-2 shrink-0"
                style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
              >
                <div className={`flex justify-start ${busy ? "invisible" : ""}`}>
                  <HamburgerButton
                    onClick={() => setMenuOpen(true)}
                    disabled={busy}
                    expanded={menuOpen}
                    label={t("menu.title")}
                  />
                </div>
                <div className="text-center min-w-0 px-1">
                  <h1 className="text-xl font-extrabold text-primary whitespace-nowrap">
                    <span aria-hidden="true">🚜 </span>Kisaan Saathi
                  </h1>
                  <p className="text-sm text-text/70 font-medium whitespace-nowrap overflow-hidden text-ellipsis">
                    {t("ask.subtitle")}
                  </p>
                </div>
                <div className={`flex justify-end min-w-0 ${busy ? "invisible" : ""}`}>
                  <button
                    type="button"
                    onClick={() => goTo("language")}
                    disabled={busy}
                    aria-label={t("menu.language")}
                    className="min-w-0 max-w-full min-h-[44px] flex items-center gap-1 bg-surface rounded-full px-3 text-sm font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="hidden min-[380px]:inline" aria-hidden="true">{langObj?.flag}</span>
                    <span className="truncate">{langObj?.native}</span>
                  </button>
                </div>
              </header>

              <main className="flex-1 min-h-0 overflow-y-auto px-4 pb-4">
                {empty ? (
                  <div className="flex flex-col gap-5 pt-1">
                    <TodayCard onOpenWeather={() => goTo("weather")} />
                    <section aria-labelledby="examples-title">
                      <h2 id="examples-title" className="text-base font-bold text-text mb-2">
                        {t("ask.examplesTitle")}
                      </h2>
                      <ul className="flex flex-col gap-2">
                        {Array.isArray(examples) && examples.map((question) => (
                          <li key={question}>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => ask({ question })}
                              className="w-full min-h-[56px] text-left bg-surface rounded-2xl px-4 py-3 text-lg font-semibold text-text flex items-center gap-3 active:scale-[0.99] transition-all disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              <span className="text-primary" aria-hidden="true">💬</span>
                              <span>{question}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 pt-1">
                    {convo.turns.map((turn) => (
                      <React.Fragment key={turn.id}>
                        <QuestionBubble text={turn.question} />
                        <AnswerBubble turn={turn} autoPlay={turn.id === autoPlayId} />
                      </React.Fragment>
                    ))}
                    {convo.pending && (
                      <>
                        {convo.pending.question && <QuestionBubble text={convo.pending.question} />}
                        <ProcessingBubble waitSeconds={waitSeconds} onCancel={() => cancelRef.current?.()} />
                      </>
                    )}
                    {convo.phase === "idle" && convo.turns.length > 0 && (
                      <div className="flex flex-col items-center gap-3 pt-2">
                        <button
                          type="button"
                          onClick={() => dispatch({ type: "newTopic" })}
                          className="min-h-[44px] px-5 rounded-full bg-surface text-primary font-bold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          {t("ask.newTopic")}
                        </button>
                        <p className="text-xs text-text/70 text-center px-4 leading-relaxed">{t("ask.disclaimer")}</p>
                      </div>
                    )}
                  </div>
                )}

                {convo.phase === "error" && (
                  <div role="alert" className="mt-4 bg-white rounded-2xl p-4 shadow-sm border-l-4 border-red-700 fade-in">
                    <p className="text-lg font-bold text-text">
                      {convo.errorCode === "network" || convo.errorCode === "timeout" ? t("ask.errTitle") : t("ask.wentWrong")}
                    </p>
                    <p className="text-base text-text/80 mt-1 leading-relaxed">{t(`errors.${convo.errorCode}`)}</p>
                    <button
                      type="button"
                      onClick={retry}
                      className="mt-3 min-h-[48px] px-6 rounded-full bg-primary text-white font-bold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary"
                    >
                      {t("common.retry")}
                    </button>
                  </div>
                )}
                <div ref={threadEndRef} />
              </main>

              {/* Mic dock: big when the thread is empty, compact under a thread. */}
              <div className="shrink-0 flex flex-col items-center px-4 pt-3 pb-4 bg-background border-t border-surface-dark/60">
                {convo.phase === "recording" && (
                  <p className="text-lg font-bold text-primary mb-3">{t("ask.listening")}</p>
                )}
                {convo.phase !== "recording" && convo.notice && (
                  <p role="status" className="mb-3 max-w-xs text-center text-sm font-semibold text-red-800">
                    {t(`errors.${convo.notice}`)}
                  </p>
                )}
                <VoiceRecorder
                  size={empty ? "large" : "compact"}
                  disabled={convo.phase === "processing"}
                  onStart={() => dispatch({ type: "recordStart" })}
                  onRecorded={(blob) => ask({ blob })}
                  onError={(code) => dispatch({ type: "fail", code })}
                  onDiscard={() => dispatch({ type: "fail", code: "cancelled" })}
                />
                {(convo.phase === "idle" || convo.phase === "error") && (
                  <div className="mt-3 text-center">
                    <p className="text-base font-bold text-text">{t("ask.hold")}</p>
                    {lang !== "en" && <p className="text-sm text-text/70">{t("ask.holdSub")}</p>}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ═══════ OTHER SCREENS (each scrolls on its own) ═══════ */}
          {screen !== "ask" && (
            <div className="screen-scroll flex-1 min-h-0 overflow-y-auto">
              {screen === "weather" && <WeatherScreen onBack={goHome} onNavigate={goTo} />}
              {screen === "mandi" && <MandiPricesScreen onBack={goHome} />}
              {screen === "farm" && <MyFarmScreen onBack={goHome} onNavigate={goTo} />}
              {screen === "language" && (
                <LanguageScreen
                  mode={firstLaunchRef.current ? "firstlaunch" : "menu"}
                  onBack={goHome}
                  onDone={() => {
                    firstLaunchRef.current = false;
                    goHome();
                  }}
                />
              )}
              {screen === "help" && (
                <HelpScreen onBack={goHome} canInstall={Boolean(installEvent)} onInstall={doInstall} />
              )}
              {screen === "offline" && (
                <OfflineScreen onBack={goHome} onRetrySuccess={offlineRetrySuccess} onNavigate={goTo} />
              )}
            </div>
          )}
        </div>

        {showNav && <BottomNav current={tab} onSelect={goTo} disabled={busy} />}

        {/* Screen-reader announcement of the voice flow's state. */}
        <p className="sr-only" aria-live="polite">{liveText}</p>

        <HamburgerMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          onNavigate={goTo}
          canInstall={Boolean(installEvent)}
          onInstall={doInstall}
        />
      </div>
    </div>
  );
}
