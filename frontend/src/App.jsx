import React, { useState, useEffect, useRef } from "react";
import { LANGUAGES } from "./LanguagePicker.jsx";
import VoiceRecorder from "./VoiceRecorder.jsx";
import AudioPlayer from "./AudioPlayer.jsx";
import TranscriptView, { decodeBase64Utf8 } from "./TranscriptView.jsx";
import HamburgerMenu, { HamburgerButton } from "./components/HamburgerMenu.jsx";
import TodayCard from "./components/TodayCard.jsx";
import WeatherScreen from "./screens/WeatherScreen.jsx";
import MandiPricesScreen from "./screens/MandiPricesScreen.jsx";
import MyFarmScreen from "./screens/MyFarmScreen.jsx";
import LanguageScreen from "./screens/LanguageScreen.jsx";
import HelpScreen from "./screens/HelpScreen.jsx";
import OfflineScreen from "./screens/OfflineScreen.jsx";
import { useLang, hasStoredLang } from "./i18n/LanguageContext.jsx";

const UI = {
  te: {
    subtitle: "మీ వ్యవసాయ సహాయకుడు",
    hold: "మాట్లాడటానికి నొక్కి పట్టుకోండి",
    holdEn: "Hold the button and speak",
    listening: "వింటున్నాము...",
    stopHint: "మాట్లాడటం ఆపివేసినప్పుడు రికార్డింగ్ ఆగిపోతుంది.",
    proc1: "సమాచారం సేకరిస్తున్నాము...",
    proc2: "వాతావరణం మరియు మంది ధరలు తెస్తున్నాము...",
    example: '"ఈ రోజు వాతావరణం ఎలా ఉంది?"',
    errTitle: "సంపర్కం విఫలమైంది",
    errDesc: "దయచేసి మీ ఇంటర్నెట్ కనెక్షన్ తనిఖీ చేసి మళ్ళీ ప్రయత్నించండి.",
    retry: "మళ్ళీ ప్రయత్నించండి",
    disclaimer: "మంది ధరలు అంచనా మాత్రమే. విక్రయం ముందు స్థానిక మంది వద్ద ధర నిర్ధారించుకోండి.",
    asksLabel: "కిసాన్ సాథీ అడుగుతున్నారు",
    answerHint: "బటన్ నొక్కి పట్టుకుని సమాధానం చెప్పండి",
    askAnother: "మరో ప్రశ్న అడగండి",
    wentWrong: "ఏదో తప్పు జరిగింది. దయచేసి మళ్లీ ప్రయత్నించండి.",
  },
  hi: {
    subtitle: "आपका खेती सहायक",
    hold: "बोलने के लिए दबाकर रखें",
    holdEn: "Hold the button and speak",
    listening: "सुन रहे हैं...",
    stopHint: "बोलना बंद करने पर रिकॉर्डिंग रुक जाएगी।",
    proc1: "जानकारी जुटा रहे हैं...",
    proc2: "मौसम और मंडी के भाव ला रहे हैं...",
    example: '"आज मौसम कैसा रहेगा?"',
    errTitle: "संपर्क टूट गया है",
    errDesc: "कृपया अपना इंटरनेट कनेक्शन जाँचें और फिर से कोशिश करें.",
    retry: "पुनः प्रयास करें",
    disclaimer: "मंडी भाव अनुमानित हैं। बेचने से पहले अपनी स्थानीय मंडी से भाव की पुष्टि करें।",
    asksLabel: "किसान साथी पूछ रहे हैं",
    answerHint: "बटन दबाकर रखें और जवाब दें",
    askAnother: "एक और सवाल पूछें",
    wentWrong: "कुछ गड़बड़ हुई। कृपया फिर से कोशिश करें।",
  },
  kn: {
    subtitle: "ನಿಮ್ಮ ಕೃಷಿ ಸಹಾಯಕ",
    hold: "ಮಾತನಾಡಲು ಒತ್ತಿ ಹಿಡಿಯಿರಿ",
    holdEn: "Hold the button and speak",
    listening: "ಕೇಳುತ್ತಿದ್ದೇವೆ...",
    stopHint: "ಮಾತನಾಡುವುದನ್ನು ನಿಲ್ಲಿಸಿದಾಗ ರೆಕಾರ್ಡಿಂಗ್ ನಿಲ್ಲುತ್ತದೆ.",
    proc1: "ಮಾಹಿತಿ ಸಂಗ್ರಹಿಸುತ್ತಿದ್ದೇವೆ...",
    proc2: "ಹವಾಮಾನ ಮತ್ತು ಮಂಡಿ ಬೆಲೆಗಳನ್ನು ತರುತ್ತಿದ್ದೇವೆ...",
    example: '"ಇವತ್ತು ಹವಾಮಾನ ಹೇಗಿದೆ?"',
    errTitle: "ಸಂಪರ್ಕ ವಿಫಲವಾಗಿದೆ",
    errDesc: "ದಯವಿಟ್ಟು ನಿಮ್ಮ ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕವನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    retry: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ",
    disclaimer: "ಮಂಡಿ ಬೆಲೆಗಳು ಅಂದಾಜು ಮಾತ್ರ. ಮಾರಾಟ ಮಾಡುವ ಮೊದಲು ಸ್ಥಳೀಯ ಮಂಡಿಯಲ್ಲಿ ಬೆಲೆ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.",
    asksLabel: "ಕಿಸಾನ್ ಸಾಥಿ ಕೇಳುತ್ತಿದ್ದಾರೆ",
    answerHint: "ಬಟನ್ ಒತ್ತಿ ಹಿಡಿದು ಉತ್ತರಿಸಿ",
    askAnother: "ಇನ್ನೊಂದು ಪ್ರಶ್ನೆ ಕೇಳಿ",
    wentWrong: "ಏನೋ ತಪ್ಪಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  },
  ta: {
    subtitle: "உங்கள் விவசாய உதவியாளர்",
    hold: "பேச பொத்தானை அழுத்திப் பிடிக்கவும்",
    holdEn: "Hold the button and speak",
    listening: "கேட்டுக்கொண்டிருக்கிறோம்...",
    stopHint: "பேசுவதை நிறுத்தும்போது பதிவு நிற்கும்.",
    proc1: "தகவல் சேகரிக்கிறோம்...",
    proc2: "வானிலை மற்றும் மண்டி விலைகளை கொண்டுவருகிறோம்...",
    example: '"இன்று வானிலை எப்படி இருக்கும்?"',
    errTitle: "இணைப்பு துண்டிக்கப்பட்டது",
    errDesc: "உங்கள் இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.",
    retry: "மீண்டும் முயற்சிக்கவும்",
    disclaimer: "மண்டி விலைகள் தோராயமானவை. விற்பனை செய்வதற்கு முன் உள்ளூர் மண்டியில் விலையை உறுதிப்படுத்தவும்.",
    asksLabel: "கிஸான் சாத்தி கேட்கிறார்",
    answerHint: "பொத்தானை அழுத்திப் பிடித்து பதிலளிக்கவும்",
    askAnother: "இன்னொரு கேள்வி கேளுங்கள்",
    wentWrong: "ஏதோ தவறு நடந்துவிட்டது. மீண்டும் முயற்சிக்கவும்.",
  },
  en: {
    subtitle: "Your farming helper",
    hold: "Hold the button and speak",
    holdEn: "Hold the button and speak",
    listening: "Listening...",
    stopHint: "Recording stops when you stop speaking.",
    proc1: "Getting information...",
    proc2: "Bringing weather and mandi prices...",
    example: '"How is the weather today?"',
    errTitle: "Connection failed",
    errDesc: "Check your internet and try again.",
    retry: "Try again",
    disclaimer: "Mandi prices are only a guide. Confirm the price at your local mandi before selling.",
    asksLabel: "Kisaan Saathi asks",
    answerHint: "Hold the button and answer",
    askAnother: "Ask another question",
    wentWrong: "Something went wrong. Please try again.",
  },
};

const SUB_SCREENS = ["weather", "mandi", "farm", "language", "help", "offline"];

// Home quick-action tiles: change the set in this one line.
const HOME_TILES = ["weather", "mandi", "farm"];

// Green inline-SVG icons for the home tiles (mic stays the only yellow).
const TILE_ICONS = {
  weather: (
    <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="9" cy="8" r="2.6" />
      <path d="M18.5 10.5a5 5 0 0 0-9.7-1.7A4 4 0 0 0 7.5 16.5h11a3 3 0 0 0-.5-6z" />
    </svg>
  ),
  mandi: (
    <svg className="w-7 h-7" fill="currentColor" viewBox="0 0 24 24">
      <path d="M20 4H4v2h16V4zm1 10v-2l-1-5H4l-1 5v2h1v6h10v-6h4v6h2v-6h1zm-9 4H6v-4h6v4zm-6-10h12l.7 3H4.3L5 6z" />
    </svg>
  ),
  farm: (
    <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21v-8" />
      <path d="M12 13c0-3.5 3-6 7-6 0 4-3 6-7 6z" />
      <path d="M12 13c0-3.5-3-6-7-6 0 4 3 6 7 6z" />
    </svg>
  ),
};

/* ────────────────────────────────────────────────────────────
   App component — single state machine (+ sub-screens, no router)
   ──────────────────────────────────────────────────────────── */
export default function App() {
  const [screen, setScreen] = useState(() => (hasStoredLang() ? "idle" : "language"));
  const { lang, t } = useLang();
  // `errors.*` i18n key of the last failure (shown on the error screen).
  const [errorCode, setErrorCode] = useState("");
  // Short inline note under the mic (e.g. recording too short).
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState(null);
  // Aborts the in-flight /ask request (Cancel on the processing screen).
  const cancelRef = useRef(null);
  // Clarification-turn conversation state (server is stateless; the client
  // keeps history + clarifyCount and sends them with each /ask request).
  const [history, setHistory] = useState([]);
  const [clarifyCount, setClarifyCount] = useState(0);
  const [clarify, setClarify] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [installEvent, setInstallEvent] = useState(null);
  const timerRef = useRef(null);
  // History-API depth for sub-screen navigation (browser back -> home).
  const pushedRef = useRef(false);
  // Screen to return to after OfflineScreen retry succeeds.
  const preOfflineRef = useRef("idle");
  // Live mirror of `screen` for event listeners.
  const screenRef = useRef(screen);
  screenRef.current = screen;

  // First-launch capture: stays "firstlaunch" for this mount even after select.
  const firstLaunchRef = useRef(!hasStoredLang());

  const s = UI[lang] || UI.hi;
  const langObj = LANGUAGES.find((l) => l.code === lang);
  const menuStrings = {
    title: t("menu.title"),
    ask: t("menu.ask"), askSub: t("menu.askSub"),
    weather: t("menu.weather"), weatherSub: t("menu.weatherSub"),
    mandi: t("menu.mandi"), mandiSub: t("menu.mandiSub"),
    farm: t("menu.farm"), farmSub: t("menu.farmSub"),
    language: t("menu.language"), languageSub: t("menu.languageSub"),
    help: t("menu.help"), helpSub: t("menu.helpSub"),
    close: t("menu.close"),
    installApp: t("common.installApp"), installAppSub: t("common.installAppSub"),
  };

  // Seconds spent recording or waiting for the answer (the processing
  // screen uses it to show the "server is waking up" hint).
  useEffect(() => {
    if (screen === "recording" || screen === "processing") {
      setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((p) => p + 1), 1000);
    } else {
      clearInterval(timerRef.current);
    }
    return () => clearInterval(timerRef.current);
  }, [screen]);

  // Revoke old audio URL on new result
  useEffect(() => {
    return () => { if (result?.audioUrl) URL.revokeObjectURL(result.audioUrl); };
  }, [result]);

  // Revoke old clarification audio URL when it is replaced
  useEffect(() => {
    return () => { if (clarify?.audioUrl) URL.revokeObjectURL(clarify.audioUrl); };
  }, [clarify]);

  // Capture PWA install prompt (menu + help show "Install app" only then).
  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallEvent(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  // Browser/Android back button: one history entry per sub-screen.
  useEffect(() => {
    try {
      window.history.replaceState({ s: "idle" }, "");
    } catch {
      // ignore (non-browser env)
    }
    const onPop = (e) => {
      const next = (e && e.state && e.state.s) || "idle";
      pushedRef.current = Boolean(e && e.state && e.state.s && e.state.s !== "idle");
      setMenuOpen(false);
      setScreen(next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Offline detection: show OfflineScreen when the device goes offline.
  useEffect(() => {
    const onOffline = () => {
      preOfflineRef.current = screenRef.current;
      setMenuOpen(false);
      setScreen("offline");
    };
    window.addEventListener("offline", onOffline);
    return () => window.removeEventListener("offline", onOffline);
  }, []);

  const fmtTime = (sec) => `${Math.floor(sec / 60)}:${(sec % 60).toString().padStart(2, "0")}`;

  const busyRecording = screen === "recording" || screen === "processing";

  // Sub-screen navigation (ignored while recording/processing).
  const goSub = (target) => {
    if (busyRecording) return;
    if (target === screen) return;
    try {
      window.history.pushState({ s: target }, "");
      pushedRef.current = true;
    } catch {
      // ignore
    }
    setMenuOpen(false);
    setScreen(target);
  };

  // Back from a sub-screen -> home (unwinds the pushed entry when present).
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
    setScreen("idle");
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

  const onRecStart = () => {
    setNotice("");
    setScreen("recording");
  };
  const onRecStop = () => { };
  const onProcessing = (cancel) => {
    cancelRef.current = cancel;
    setScreen("processing");
  };
  const cancelAsk = () => cancelRef.current?.();
  const onCancelled = () => {
    cancelRef.current = null;
    setScreen("idle");
  };
  const onResult = (data) => {
    cancelRef.current = null;
    const turnType = data.turnType || "answer";
    const userText = decodeBase64Utf8(data.transcriptB64);
    const assistantText = decodeBase64Utf8(data.answerB64);
    const exchange = [
      { role: "user", text: userText },
      { role: "assistant", text: assistantText },
    ];
    if (turnType === "clarify") {
      // Clarification turn: back to the idle/home layout with a card above
      // the mic showing the assistant's spoken question. AudioPlayer
      // auto-plays the clarification audio; its play/pause is the replay.
      if (clarify?.audioUrl) URL.revokeObjectURL(clarify.audioUrl);
      // Never append unreliable transcripts to history.
      if (data.clarifyReason !== "low_confidence" && userText && assistantText) {
        setHistory((h) => [...h, ...exchange].slice(-6));
      }
      setClarifyCount((c) => c + 1);
      setClarify({ audioUrl: data.audioUrl, answerB64: data.answerB64, reason: data.clarifyReason });
      setResult(null);
      setScreen("idle");
      return;
    }
    // Resolved answer: keep it in the conversation so the farmer can ask a
    // follow-up ("and how much fertilizer for that?"). The server marks
    // turns that must stay out (e.g. the "could not understand" message).
    if (clarify?.audioUrl) URL.revokeObjectURL(clarify.audioUrl);
    setClarify(null);
    setClarifyCount(0);
    if (data.recordHistory !== false && userText && assistantText) {
      setHistory((h) => [...h, ...exchange].slice(-6));
    }
    pushedRef.current = false;
    setResult(data);
    setScreen("response");
  };
  const onError = (code) => {
    cancelRef.current = null;
    // An accidental tap is not an error page: note it under the mic.
    if (code === "tooShort") {
      setNotice(code);
      setScreen("idle");
      return;
    }
    setErrorCode(code || "server");
    // Offline at failure time -> OfflineScreen, not the generic error screen.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      preOfflineRef.current = screenRef.current === "offline" ? "idle" : screenRef.current;
      setScreen("offline");
      return;
    }
    setScreen("error");
  };

  // Retry after an error: back to the mic, keeping the conversation.
  const retryAfterError = () => {
    setErrorCode("");
    setScreen("idle");
  };

  // Answer screen -> mic, conversation kept for a follow-up question.
  const askFollowUp = () => {
    if (result?.audioUrl) URL.revokeObjectURL(result.audioUrl);
    setResult(null);
    setMenuOpen(false);
    pushedRef.current = false;
    setScreen("idle");
  };

  const startNewTopic = () => {
    setHistory([]);
    setClarifyCount(0);
  };

  const reset = () => {
    if (result?.audioUrl) URL.revokeObjectURL(result.audioUrl);
    if (clarify?.audioUrl) URL.revokeObjectURL(clarify.audioUrl);
    setResult(null);
    setClarify(null);
    setHistory([]);
    setClarifyCount(0);
    setErrorCode("");
    setNotice("");
    setMenuOpen(false);
    pushedRef.current = false;
    setScreen("idle");
  };

  const offlineRetrySuccess = () => {
    const prev = preOfflineRef.current;
    if (prev === "recording" || prev === "processing" || prev === "offline") {
      setScreen("idle");
    } else {
      setScreen(prev);
    }
  };

  const isHome = screen === "idle" || screen === "recording";

  return (
    /* Full-viewport cream background */
    <div className="min-h-screen w-full bg-background font-body">
      {/* Centered phone frame */}
      <div className="max-w-[430px] mx-auto min-h-screen relative bg-background shadow-xl border-x border-surface-dark/30">

        {/* ═══════ IDLE & RECORDING (Always mounted, hidden if not active) ═══════ */}
        <div className={`flex flex-col min-h-screen fade-in ${isHome ? "" : "hidden"}`}>
          <header
            className="grid grid-cols-[1fr_auto_1fr] items-center px-5 pb-2"
            style={{ paddingTop: "max(1.5rem, env(safe-area-inset-top))" }}
          >
            <div className="flex justify-start">
              <div className={busyRecording ? "invisible" : ""}>
                <HamburgerButton
                  onClick={() => setMenuOpen(true)}
                  disabled={busyRecording}
                  expanded={menuOpen}
                  label={menuStrings.title}
                />
              </div>
            </div>
            <div className="text-center min-w-0 px-1">
              <h1 className="text-lg min-[360px]:text-xl sm:text-2xl font-extrabold text-primary whitespace-nowrap">
                <span>🚜</span><span>Kisaan Saathi</span>
              </h1>
              {screen === "idle" && (
                <p className="text-xs sm:text-sm text-text/70 font-medium mt-0.5 whitespace-nowrap overflow-hidden text-ellipsis">{s.subtitle}</p>
              )}
            </div>
            <div className="flex justify-end min-w-0">
              <button
                onClick={() => goSub("language")}
                disabled={busyRecording}
                aria-label={menuStrings.language}
                className={`min-w-0 max-w-full flex items-center gap-1 bg-surface rounded-full px-3 py-1.5 text-xs sm:text-sm font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${busyRecording ? "invisible" : ""}`}
              >
                <span className="hidden min-[380px]:inline" aria-hidden="true">{langObj?.flag}</span>
                <span className="truncate">{langObj?.native}</span>
              </button>
            </div>
          </header>

          <main className="flex-1 flex flex-col items-center justify-center px-5 pb-4">
            {screen === "recording" && (
              <>
                <p className="text-xl font-bold text-primary mb-1">{s.listening}</p>
                <p className="text-sm text-text/70 font-medium mb-6">{fmtTime(elapsed)}</p>
              </>
            )}

            <VoiceRecorder
              lang={lang} history={history} clarifyCount={clarifyCount}
              isRecording={screen === "recording"}
              onRecordingStart={onRecStart} onRecordingStop={onRecStop}
              onProcessing={onProcessing} onResult={onResult} onError={onError}
              onCancelled={onCancelled}
            />

            {screen === "idle" && notice && (
              <p role="status" className="mt-4 max-w-xs text-center text-sm font-semibold text-red-800">
                {t(`errors.${notice}`)}
              </p>
            )}

            {screen === "idle" && !clarify && history.length > 0 && (
              <div className="mt-4 flex items-center gap-2 bg-primary/10 rounded-full pl-4 pr-1 py-1 max-w-xs fade-in">
                <span className="text-sm font-semibold text-primary">{t("ask.continuing")}</span>
                <button
                  type="button"
                  onClick={startNewTopic}
                  className="min-h-[40px] px-3 rounded-full bg-white text-sm font-bold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {t("ask.newTopic")}
                </button>
              </div>
            )}

            {screen === "idle" && clarify && (
              <div className="w-full max-w-xs mt-6 bg-white rounded-2xl px-5 py-4 shadow-sm fade-in">
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-xs">
                    🌾
                  </span>
                  <span className="text-xs font-bold text-primary uppercase tracking-wide">
                    {s.asksLabel}
                  </span>
                </div>
                <p className="text-text text-base leading-relaxed mb-3">
                  {decodeBase64Utf8(clarify.answerB64)}
                </p>
                <AudioPlayer audioUrl={clarify.audioUrl} />
                <p className="text-xs text-text/70 text-center font-medium mt-3">
                  {s.answerHint}
                </p>
              </div>
            )}

            {screen === "idle" && (
              <>
                <div className="mt-6 text-center">
                  <p className="text-lg font-bold text-text">{s.hold}</p>
                  {lang !== "en" && (
                    <p className="text-sm text-text/70 mt-1">{s.holdEn}</p>
                  )}
                </div>

                <div className="hide-on-short flex items-end gap-1 mt-5">
                  {[16, 24, 32, 40, 32, 24, 16, 24, 16].map((h, i) => (
                    <div key={i} className="w-1 rounded-full bg-primary/20" style={{ height: h }} />
                  ))}
                </div>

                <div className="hide-on-short mt-5 bg-surface rounded-full px-4 py-2.5 flex items-center gap-2 max-w-xs">
                  <span className="text-base flex-shrink-0">💡</span>
                  <p className="text-sm text-text/70 font-medium">{s.example}</p>
                </div>
              </>
            )}

            {screen === "recording" && (
              <>
                <div className="flex items-center gap-1.5 mt-8 h-12">
                  {/* Fixed heights: the CSS wave-pulse keyframes provide the
                      motion (decorative only). No per-render randomness, so
                      heights never jump when React re-renders. */}
                  {[22, 30, 18, 34, 26, 38, 20, 32, 24].map((h, i) => (
                    <div key={i} className="wave-bar w-1.5 rounded-full bg-primary"
                      style={{ height: `${h}px` }} />
                  ))}
                </div>

                <div className="mt-6 bg-surface rounded-full px-4 py-2 max-w-xs">
                  <p className="text-xs text-text/70 text-center font-medium">{s.stopHint}</p>
                </div>
              </>
            )}
          </main>

          {/* ═══════ HOME BOTTOM (idle only — never during recording) ═══════ */}
          {screen === "idle" && (
            <div className="px-5" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
              <div className="mb-2">
                <TodayCard onOpenWeather={() => goSub("weather")} />
              </div>
              <div className="grid grid-cols-3 gap-2">
                {HOME_TILES.map((id) => (
                  <button
                    key={id}
                    onClick={() => goSub(id)}
                    className="min-h-[88px] rounded-2xl bg-surface shadow-sm flex flex-col items-center justify-center gap-1.5 text-primary active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {TILE_ICONS[id]}
                    <span className="text-xs font-bold text-text text-center leading-tight px-1">
                      {menuStrings[id]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ═══════ SUB-SCREENS ═══════ */}
        {screen === "weather" && (
          <WeatherScreen onBack={goHome} onNavigate={goSub} />
        )}
        {screen === "mandi" && (
          <MandiPricesScreen onBack={goHome} />
        )}
        {screen === "farm" && (
          <MyFarmScreen onBack={goHome} onNavigate={goSub} />
        )}
        {screen === "language" && (
          <LanguageScreen
            mode={firstLaunchRef.current ? "firstlaunch" : "menu"}
            onBack={goHome}
            onDone={goHome}
          />
        )}
        {screen === "help" && (
          <HelpScreen onBack={goHome} canInstall={Boolean(installEvent)} onInstall={doInstall} />
        )}
        {screen === "offline" && (
          <OfflineScreen onBack={goHome} onRetrySuccess={offlineRetrySuccess} onNavigate={goSub} />
        )}

        {/* ═══════ PROCESSING ═══════ */}
        {screen === "processing" && (
          <div className="flex flex-col min-h-screen items-center justify-center px-5 fade-in">
            <div className="loading-ring w-28 h-28 flex items-center justify-center mb-6">
              <svg className="w-8 h-8 text-primary/60" fill="currentColor" viewBox="0 0 24 24">
                <rect x="3" y="9" width="2" height="6" rx="1" />
                <rect x="7" y="6" width="2" height="12" rx="1" />
                <rect x="11" y="4" width="2" height="16" rx="1" />
                <rect x="15" y="6" width="2" height="12" rx="1" />
                <rect x="19" y="9" width="2" height="6" rx="1" />
              </svg>
            </div>
            <p className="text-base font-semibold text-text/70 text-center">{s.proc1}</p>
            <p className="text-sm text-text/70 text-center mt-1">{s.proc2}</p>
            {elapsed >= 10 && (
              <p className="text-sm font-medium text-text/70 text-center mt-4 max-w-xs fade-in">{t("ask.slow")}</p>
            )}
            <button
              type="button"
              onClick={cancelAsk}
              className="mt-8 min-h-[48px] px-8 rounded-full bg-surface text-primary font-bold active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {t("ask.cancel")}
            </button>
          </div>
        )}

        {/* ═══════ RESPONSE ═══════ */}
        {screen === "response" && result && (
          <div className="flex flex-col min-h-screen fade-in">
            <header className="flex items-center px-5 pb-3" style={{ paddingTop: "max(1.5rem, env(safe-area-inset-top))" }}>
              <button id="back-button" onClick={reset}
                className="mr-3 w-9 h-9 rounded-full bg-surface flex items-center justify-center hover:bg-surface-dark transition-colors">
                <svg className="w-5 h-5 text-primary" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <h1 className="text-xl font-extrabold text-primary flex items-center gap-2">
                <span>🚜</span><span>Kisaan Saathi</span>
              </h1>
            </header>

            <main className="flex-1 px-5 pb-6 overflow-y-auto">
              <div className="mb-4">
                <AudioPlayer audioUrl={result.audioUrl} />
              </div>

              <div className="mb-5">
                <TranscriptView transcriptB64={result.transcriptB64} answerB64={result.answerB64} />
              </div>

              <button id="ask-follow-up" type="button" onClick={askFollowUp}
                className="w-full bg-primary text-white font-bold text-base rounded-full py-4 flex items-center justify-center gap-2 hover:bg-primary/90 active:scale-[0.98] transition-all shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary">
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
                  <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
                </svg>
                {t("ask.followUp")}
              </button>

              <button id="ask-another" type="button" onClick={reset}
                className="w-full mt-3 min-h-[52px] bg-surface text-primary font-bold text-base rounded-full flex items-center justify-center hover:bg-surface-dark active:scale-[0.98] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                {s.askAnother}
              </button>

              <p className="text-xs text-text/70 text-center mt-4 px-4 leading-relaxed">{s.disclaimer}</p>
            </main>
          </div>
        )}

        {/* ═══════ ERROR ═══════ */}
        {screen === "error" && (
          <div className="flex flex-col min-h-screen fade-in">
            <header className="flex items-center justify-between px-5 pb-2" style={{ paddingTop: "max(1.5rem, env(safe-area-inset-top))" }}>
              <h1 className="text-2xl font-extrabold text-primary flex items-center gap-2">
                <span>🚜</span><span>Kisaan Saathi</span>
              </h1>
              <div className="flex items-center gap-1 bg-surface rounded-full px-3 py-1.5 text-sm font-semibold text-primary">
                <span>{langObj?.flag}</span><span>{langObj?.native}</span>
              </div>
            </header>

            <main className="flex-1 flex flex-col items-center justify-center px-6 pb-8">
              {/* Error icon with red glow */}
              <div className="relative mb-6">
                <div className="absolute inset-0 bg-red-100 rounded-3xl blur-xl opacity-60" />
                <div className="relative w-24 h-24 bg-white rounded-3xl shadow-sm flex items-center justify-center">
                  <svg className="w-12 h-12 text-primary" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round"
                      d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                  </svg>
                </div>
              </div>

              <h2 className="text-xl font-bold text-text text-center mb-2">
                {errorCode === "network" || errorCode === "timeout" ? s.errTitle : s.wentWrong}
              </h2>
              <p role="alert" className="text-base text-text/80 text-center mb-6 max-w-xs leading-relaxed">
                {t(`errors.${errorCode || "server"}`)}
              </p>

              <button id="retry-button" type="button" onClick={retryAfterError}
                className="w-full max-w-xs bg-primary text-white font-bold text-base rounded-full py-4 flex items-center justify-center gap-2 hover:bg-primary/90 active:scale-[0.98] transition-all shadow-md mb-3">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round"
                    d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
                </svg>
                {s.retry}
              </button>

              <button id="go-back-link" onClick={reset}
                className="text-primary font-semibold text-sm hover:underline bg-transparent border-none cursor-pointer">
                {t("common.goBack")}
              </button>
            </main>
          </div>
        )}

        {/* Screen-reader announcement of the voice flow's state. */}
        <p className="sr-only" aria-live="polite">
          {screen === "recording" ? s.listening : screen === "processing" ? s.proc1 : ""}
        </p>

        {/* ═══════ HAMBURGER MENU ═══════ */}
        <HamburgerMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          onNavigate={(id) => {
            if (id === "idle") return;
            if (SUB_SCREENS.includes(id)) goSub(id);
          }}
          canInstall={Boolean(installEvent)}
          onInstall={doInstall}
        />

      </div>
    </div>
  );
}
