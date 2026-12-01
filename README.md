# 🚜 Kisaan Saathi — किसान साथी

**Regional Language Voice Assistant for Indian Farmers.**

A voice-in, voice-out web app. Farmers pick their language (Telugu, Hindi,
Kannada, Tamil, or English), hold a button, ask a question out loud, and hear a short
spoken answer grounded in live weather data and government crop price
information.

## Core Features

1. **Crop Advisory** — sowing time, fertilizer/irrigation guidance, crop
   selection advice, grounded with live weather data.
2. **Disease / Pest Diagnosis** — general safe first-step guidance only,
   with mandatory referral to the local KVK (Krishi Vigyan Kendra) for
   confirmation. Never recommends specific pesticide brands or dosages.
3. **Weather Updates** — live temperature, humidity, rainfall, and rain
   probability from Open-Meteo, referenced naturally in answers.
4. **MSP Information** — Minimum Support Price data from a bundled JSON
   file, with reminders to verify at the local mandi.

## Project Structure

```
Kisaan Saathi/
├── backend/
│   ├── main.py              FastAPI app: /v2/ask, /v2/audio/{id}, /ask (legacy), /weather, /weather/speech, /msp, /health
│   ├── speech.py            Speech-provider interface (STT_PROVIDER / TTS_PROVIDER) + cached fixed-message audio
│   ├── stt.py               Whisper STT (Groq whisper-large-v3-turbo or OpenAI whisper-1)
│   ├── confidence.py        Rejects unreliable transcripts before they reach the AI
│   ├── clarify_messages.py  Static "please repeat" / give-up messages (5 languages)
│   ├── llm.py               Gemini (google-genai SDK, strict JSON schema) with model fallback list
│   ├── tts.py               gTTS text-to-speech
│   ├── weather.py           Open-Meteo 7-day forecast (cached) + rule-based farming tip
│   ├── context.py           Weather forecast + MSP block for the AI prompt
│   ├── farm.py              My Farm profile sanitising
│   ├── msp_data.json        Official MSP figures (update data_as_of when they change)
│   ├── tests/               pytest suite (all external services mocked)
│   └── .env.example         Placeholder keys only — real keys go in backend/.env
├── frontend/
│   ├── src/
│   │   ├── App.jsx              Tabs, Ask thread, sending questions
│   │   ├── conversation.js      Ask state machine (useReducer) + follow-up history
│   │   ├── api.js               Backend URL, timeouts, cancel, error codes, /v2 client
│   │   ├── VoiceRecorder.jsx    Hold-to-talk mic: level ring, 30 s countdown, slide to cancel
│   │   ├── AudioPlayer.jsx      Play/pause + keyboard-seekable progress
│   │   ├── answerText.js        Sentence follow-along + number emphasis
│   │   ├── farmCrops.js         Stable crop ids for My Farm
│   │   ├── screens/             Weather, MSP, My Farm, Language, Help, Offline
│   │   ├── components/          Answer thread, bottom tabs, menu, Today card, weather icons
│   │   └── i18n/                All UI strings (te, hi, kn, ta, en)
│   ├── public/                  PWA icons, favicon
│   ├── scripts/check-strings.mjs  Translation parity check
│   ├── eslint.config.js         ESLint (recommended + React hooks rules)
│   ├── vite.config.js           Vite 5 + PWA manifest
│   └── .env.example
├── .github/workflows/ci.yml     Tests + string check + build on every push/PR
└── README.md
```

## Tests

```bash
cd backend && python -m pytest -q          # backend (no API keys needed)
cd frontend && npm run lint                # ESLint
cd frontend && npm test                    # frontend unit tests (Vitest)
cd frontend && npm run check:strings       # every string present in all 5 languages
```

## How a question is answered

The app posts the recording (or a tapped example question) to `POST /v2/ask`.
The server transcribes it, checks the transcript is reliable, asks Gemini, and
returns JSON as soon as the answer text is ready:
`{transcript, answer, turn_type, clarify_reason, record_history, audio_url}`.
The speech is generated in the background meanwhile, and the app fetches it
from `audio_url` (`GET /v2/audio/{id}`, kept for 10 minutes), so the farmer
reads the answer a few seconds before hearing it. A speech failure never hides
the text. The older `POST /ask` (one MP3 with base64 text headers) is kept so
an installed app that has not updated yet keeps working.

Error responses carry a stable code (`{"detail": {"code": "stt_failed", ...}}`);
the frontend shows the matching message in the farmer's language. Upstream error
text is logged on the server and never sent to the client.

## Setup

### 1. Get API Keys

- **OpenAI API Key** (Whisper STT): https://platform.openai.com/api-keys
- **Google Gemini API Key** (LLM): https://aistudio.google.com/app/apikey

### 2. Create `.env` Files

**Backend:**
```bash
cd backend
cp .env.example .env
# Edit .env and add your real keys
```

**Frontend:**
```bash
cd frontend
cp .env.example .env
# Default VITE_API_URL=http://localhost:8000 is fine for local dev
```

### 3. Install Dependencies

**Backend:**
```bash
cd backend
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

pip install -r requirements.txt
```

**Frontend:**
```bash
cd frontend
npm install
```

### 4. Run Dev Servers

**Backend** (terminal 1):
```bash
cd backend
uvicorn main:app --reload --port 8000
```

**Frontend** (terminal 2):
```bash
cd frontend
npm run dev
```

Open **http://localhost:5173** in your browser.

### 5. PWA Preview (production build)

PWA features don't activate under `npm run dev`. To test:
```bash
cd frontend
npm run build
npm run preview
```

## Deployment

### Backend — Render (Web Service)

| Setting | Value |
|---|---|
| **Root Directory** | `backend` |
| **Build Command** | `pip install -r requirements.txt` |
| **Start Command** | `uvicorn main:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips="*"` |
| **PYTHON_VERSION** | `3.13.0` (any 3.12+ works) |

`--proxy-headers` is required so the app sees the real client IP from
Render's proxy (used by `/ask` rate limiting) instead of the proxy's IP.

**Environment variables** (Render Dashboard → Environment):

| Variable | Required | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | Yes | Whisper STT (or Groq key starting with `gsk_`) |
| `OPENAI_BASE_URL` | Only for custom endpoints | Defaults to Groq when the key starts with `gsk_` |
| `GEMINI_API_KEY` | Yes | Gemini LLM |
| `ALLOWED_ORIGINS` | Yes (production) | Comma-separated frontend origin(s), e.g. `https://kisaan-saathi.vercel.app` (no trailing slash). Default: `http://localhost:5173,http://127.0.0.1:5173` |
| `RATE_LIMIT_ASK` | No | Per-IP limit for `POST /v2/ask` and `POST /ask`, e.g. `10/minute` (default) |
| `STT_PROVIDER` / `TTS_PROVIDER` | No | Speech providers (`whisper` / `gtts`, the defaults and only options so far; see `backend/speech.py` to add one) |
| `LLM_TIMEOUT_MS` | No | Timeout per Gemini call (default `30000`) |
| `MAX_CLARIFY_TURNS` | No | Clarification rounds before a final answer (default `2`) |
| `LOGPROB_THRESHOLD` / `NO_SPEECH_THRESHOLD` / `COMPRESSION_THRESHOLD` / `MIN_TRANSCRIPT_CHARS` | No | STT reliability tuning (defaults `-1.0` / `0.6` / `2.4` / `3`) |

`GET /health` is intentionally NOT rate limited — point Render's health
check (and any uptime monitor) at `/health`.

### Frontend — Vercel

| Setting | Value |
|---|---|
| **Root Directory** | `frontend` |
| **Framework Preset** | Vite |
| **Build Command** | `npm run build` (default) |
| **Environment variable** | `VITE_API_URL=https://<your-render-service>.onrender.com` |

After deploying the frontend, copy its `https://...vercel.app` URL into the
backend's `ALLOWED_ORIGINS` on Render and redeploy the backend.

## Troubleshooting

| Problem | Fix |
|---|---|
| **CORS errors in console** | Ensure frontend runs at `http://localhost:5173` (not 127.0.0.1 or other port). Backend CORS allows both localhost and 127.0.0.1 on port 5173. |
| **Mic not working** | Use `http://localhost:5173`, not `http://127.0.0.1:5173`. `getUserMedia` requires a secure context; `localhost` qualifies but raw IPs may not. Also check browser mic permissions. |
| **gTTS errors** | gTTS calls Google Translate servers — it requires internet access and won't work offline. |
| **Gemini 404 "model not found"** | Gemini model names get retired periodically (`gemini-2.5-flash-lite` is closed to new users). `backend/llm.py` tries each name in `MODEL_CANDIDATES` in order, on API version `v1beta` (the only one that serves `-latest` aliases); check https://ai.google.dev/gemini-api/docs/models and update that list if all of them fail. |
| **`TypeError: Client.__init__() got an unexpected keyword argument 'proxies'`** | `httpx` version is too new. Pin `httpx==0.27.2` (already in requirements.txt). Run `pip install httpx==0.27.2` if upgraded accidentally. |
| **Fonts look different from the design in dev** | Tailwind reads `tailwind.config.js` at startup: restart `npm run dev` after changing it. |

## MSP Data Note

⚠️ `backend/msp_data.json` holds the **official MSPs** approved by the Union
Cabinet: Kharif crops for marketing season 2026-27 and wheat for Rabi
marketing season 2027-28 (`data_as_of: 2026-09-30`). They are **not live
mandi prices**. When new MSPs are announced (Kharif around May–June, Rabi
around October), update the figures, each crop's `marketing_season` and
`data_as_of` (YYYY-MM-DD). The app shows an "outdated" notice once
`data_as_of` is more than 180 days old.

## License

Educational / demo project.
