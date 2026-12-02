# InterBuddy: Morning Report

Concise progress log across phases, preview-panel limitations, autonomous decisions, verification results, and exact steps to run InterBuddy on your own machine.

---

## How to Run InterBuddy on Your Own Machine

Running InterBuddy locally in a normal browser (Chrome, Safari, Firefox) avoids all preview-panel `blob:` limitations and gives instant hydration, persistent `localStorage` across routes, and full client navigation.

### 1. Get the project onto your machine
Copy or download `/home/antigravity/interbuddy` (or clone the repository once pushed to GitHub) and open a terminal inside the `interbuddy` directory.

### 2. Install dependencies
Requires Node.js 20+ (tested on Node 22):
```bash
npm install
```

### 3. Configure environment (choose Live Mode OR Sample Data Mode)

**Option A: Live Mode (real Gemini API + Google Search grounding)**
```bash
cp .env.example .env.local
```
Edit `.env.local` and add your Google AI Studio key:
```env
GEMINI_API_KEY=your_real_key_here
# Optional override (leave unset for automatic task routing:
# gemini-3.5-flash for research & scoring with 3.5-flash-lite 503 fallback,
# gemini-3.5-flash-lite for fast interview turns & plans)
# GEMINI_MODEL=gemini-3.5-flash
```
*(Make sure `INTERBUDDY_SAMPLE_MODE` is NOT set.)*

**Option B: Sample Data Mode (no API key required, clearly labeled placeholder data)**
Leave `GEMINI_API_KEY` empty and pass `INTERBUDDY_SAMPLE_MODE=1` when starting the server below.

### 4. Build and start
```bash
npm run build
# Live mode:
npm start
# Or Sample Data Mode (no API key):
INTERBUDDY_SAMPLE_MODE=1 npm start
```
*(For active local development with hot reload, `npm run dev` also works.)*

### 5. Open in your browser
Open `http://localhost:3000` in your regular browser (Chrome, Edge, or Safari for Voice Mode microphone support) and click through:
1. Intake Form (`/`)
2. Research Brief (or Skip Research notice) + Mock Interview Plan & Mode Selection (`/session/<id>/brief`)
3. Text or Voice Mock Interview with follow-ups & timer (`/session/<id>/interview`)
4. Rubric Scoring & Feedback Report (`/session/<id>/feedback`)

All tunable Gemini prompts live in `src/prompts/`. Edits take effect on the next API request.

---

## Known Antigravity Preview Side-Panel Limitations

When viewing `http://localhost:3000` inside the Antigravity side-panel preview (rather than a normal local browser), the side panel renders each page inside a `blob:https://<random-id>.scf.usercontent.goog/<uuid>` iframe with inlined scripts:

1. **~60-second initial hydration delay**: Chunk loading through the side panel takes roughly 60 seconds per page load before React hydrates (normal browsers hydrate in <1s).
2. **Per-load random `blob:` origin breaks `localStorage` across full page loads**: Every full page load in the side panel gets a new random `*.scf.usercontent.goog` hostname, so a session saved to `localStorage` on `/` is invisible after a full page navigation to `/session/<id>/brief` (causing `"Interview brief not found"`).
3. **Unreliable client-side navigation (`router.push`)**: Next.js App Router client transitions inside a `blob:` document can stall instead of transitioning to `/session/<id>/brief`.
   - **Mitigation added**: `IntakeForm` now enforces a 15-second navigation timeout and surfaces a clear `"Navigation timed out"` error banner with a **Try again** button (instead of spinning indefinitely) and points to the locally saved brief.

---

## Phase 1: Intake + Research Brief with Citations (APPROVED)
- **Built**: Next.js 16 (App Router) + TypeScript + Tailwind v4 app in `/home/antigravity/interbuddy`; `.env.example`; server-only `@google/genai` client (`src/lib/gemini/client.ts`); Google Search grounding verifier and official/candidate classifier (`src/lib/gemini/grounding.ts`); standalone prompt file (`src/prompts/research-brief.ts`); `POST /api/research`; accessible Intake Form (`src/components/IntakeForm.tsx`) and Research Brief UI (`src/components/ResearchBriefView.tsx`) with verified links, source badges, coverage honesty banner, and persisted prep checklist.
- **Verified**: Manually verified in the preview side panel and on Mac with billing enabled (live Google Search brief with 20 to 25 verified sources).

---

## Phase 2: Text-Only Mock Interview + Scoring (APPROVED)
- **Verified & Approved**: Tested live on Mac (23-source Google brief, specific follow-ups every turn, sensible 1.7/4 mixed-session scoring) plus 5-case live behavioral eval and skip-research E2E verification.
- **Post-approval polish added alongside Phase 3**:
  - **Direct coaching voice**: Feedback prompts (`src/prompts/scoring-behavioral.ts`, `src/prompts/scoring-technical.ts`) and deterministic guards (`src/lib/scoring/guards.ts`) now address the user directly as `"you"` (never `"the candidate"`) and reference `"Question N"` or quote their own words (never `"Turn N"`).
  - **Zero em dashes in AI outputs**: Added explicit no-em-dash rules to every prompt in `src/prompts/` plus server-side post-processing (`src/lib/text/sanitize.ts`) across `/api/research`, `/api/plan`, `/api/interview/turn`, and `/api/score`.
  - **Task-based Gemini model routing with 503 fallback** (`src/lib/gemini/client.ts`):
    - Research & Scoring default to `gemini-3.5-flash` with automatic fallback to `gemini-3.5-flash-lite` on HTTP 503 / overload errors.
    - Interview Turns & Plans default to `gemini-3.5-flash-lite` for fast conversational latency (with fallback to `gemini-3.5-flash`).
    - Setting `GEMINI_MODEL` in `.env.local` overrides everything.

---

## Phase 3: Voice Mode (BUILT & PLAYWRIGHT-VERIFIED; AWAITING HANDS-ON MIC REVIEW BEFORE PHASE 4)
- **Status**: Built and automated-verified with stubbed Web Speech APIs + live Gemini API; awaiting Mai's hands-on real-mic review before starting Phase 4.
- **Built**:
  - **Swappable voice abstraction (`src/lib/voice/`)**:
    - `src/lib/voice/types.ts`: Provider-agnostic `VoiceProvider` interface (`getCapabilities`, `getVoices`, `speak`, `stopSpeaking`, `startListening`, `stopListening`, `resetTranscript`, `onEvent`, `dispose`) designed for a single-point swap to Gemini Live API later (`src/lib/voice/index.ts`).
    - `src/lib/voice/web-speech.ts`: `WebSpeechVoiceProvider` wrapping browser `SpeechSynthesis` and `SpeechRecognition` / `webkitSpeechRecognition`, with continuous pause recovery (never auto-submits on silence), interim + final transcript streaming, and explicit error mapping (`mic_denied`, `stt_unsupported`, `audio_capture`, `no_speech`, `network`).
  - **Voice Mode UI** (`src/components/MockInterviewView.tsx`, enabled on `ResearchBriefView.tsx` / `MockInterviewPlanPanel.tsx`):
    - Selectable **Voice Mode** card on the Brief/Plan screen plus in-room `Text / Voice` toggle.
    - Spoken interviewer questions & 1 to 2 contextual follow-ups (using the exact same `/api/interview/turn` logic as text mode) with synchronized **Live Captions**, **Repeat Question**, **Mute/Unmute**, **Speech Speed** (`0.85x` to `1.25x`), **Voice selector**, and per-question timer.
    - Microphone recording (`Start Speaking` / `Pause Mic` / `Clear`) with live interim + final transcript preview and an explicit **`I'm done answering`** submit button.
    - Seamless **text fallback** surfaced automatically when microphone permission is denied or `SpeechRecognition` is unsupported (explicitly listing Chrome, Edge, and Safari support vs Firefox), plus an anytime `"Type answer instead"` toggle.
    - Honest **Privacy note** explaining browser speech recognition may send microphone audio to the browser vendor.
- **Verified**:
  - `npx tsc --noEmit`, `npm run lint`, `npm run build` (`--webpack`), and zero-em-dash checks passed cleanly.
  - **Live Research Brief re-verified** on paid tier (`gemini-3.5-flash`): 25 verified Google Search sources, zero em dashes.
  - **Playwright Phase 3 E2E (stubbed Speech APIs + live Gemini)**:
    - Happy path: Voice Mode selection -> spoken opening & live captions -> Repeat Question -> mic listening with interim + final transcript -> `"I'm done answering"` -> live follow-up spoken aloud -> live scoring (`3.3/4.0`, addressed to `"you"`, references `"Question 1"`, zero `"the candidate"`, zero `"Turn N"`, zero em dashes).
    - Mic-denied fallback (`not-allowed`): fallback banner + automatic text composer completes live turn cleanly.
    - Unsupported-browser fallback (`SpeechRecognition` undefined): banner names Chrome, Edge, and Safari + text composer completes live turn cleanly.
- **Stopped here**: Phase 4 (Coding Mode) has NOT started.
