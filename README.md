# InterBuddy

**InterBuddy** is a local-first, personalized mock interview coach built with Next.js, TypeScript, Tailwind CSS, Pyodide, Monaco Editor, and the Google Gemini API.

Enter your target company, role, experience level, interview round, and optional resume or job description. InterBuddy researches what that interview is actually like using Google Search grounding (with verified links and explicit source labels), runs a tailored mock interview in **Text**, **Voice**, or **Live Python Coding** mode, scores your session on an evidence-based rubric with verbatim quotes and a strictly grounded answer rewrite, and tracks your progress locally in your browser over time.

![InterBuddy Live Coding Mode workspace](docs/screenshot-coding.png)

---

## Features by Phase

### Phase 1: Intake & Citation-Backed Research Brief
- **Tailored Intake**: Company, role title, experience level (`Internship`, `New Grad / Entry-Level`, `Experienced / Industry`), interview round (`Recruiter Screen`, `Behavioral`, `Technical`, `Case Study`, `Final / Onsite Loop`), interview date, plus optional job description, resume, focus areas, and things you are nervous about.
- **Google Search Grounding Only**: Searches official company prep pages, Reddit discussions, and engineering blogs through Gemini's `googleSearch` tool (never scrapes websites directly).
- **Server-Side Citation Verification**: Strips any citation not backed by `groundingMetadata.groundingChunks`, tags every claim as **`official source`** or **`candidate reports`**, and surfaces honest coverage notices when public sources are limited or conflicting.
- **Skip-Research Fallback**: If Google Search grounding is unavailable on your API key quota (or if you prefer to jump straight in), you can skip research and practice immediately using your intake details with a persistent notice and zero ungrounded company claims.

### Phase 2: Mock Interview Plan, Text Interview & Rubric Scoring
- **Tailored Interview Plan**: Generates an interviewer persona (tone, pacing, probing style) and 4 to 6 role- and brief-grounded questions.
- **Interactive Text Mock Interview**: Live transcript, per-question timer, `Enter` to send / `Shift+Enter` for a new line, and 1 to 2 natural, specific follow-ups per question referencing what you actually said.
- **Evidence-Based Rubric Scoring (1 to 4)**:
  - **Behavioral Rubric**: Structure (STAR), Specificity, Impact / Results, Relevance to Role, Communication, Conciseness.
  - **Technical Rubric**: Problem Clarification, Approach, Correctness, Complexity Analysis, Code Quality, Communication While Coding.
  - Addresses you directly as "you", calibrated to your target experience level, with verbatim transcript/code quotes, Top 3 improvements, a strictly grounded rewrite of your weakest answer (using `[bracketed placeholders]` instead of fabricating metrics), deterministic server-side guards for empty/trivial/gibberish input, and a mandatory practice disclaimer.

### Phase 3: Voice Mode (Swappable `VoiceProvider`)
- **Spoken Questions & Live Captions**: Interviewer speaks each question and follow-up via `SpeechSynthesis` with synchronized live captions, **Repeat Question**, **Mute/Unmute**, **Speed (`0.85x` to `1.25x`)**, and **Voice** selection.
- **Microphone Answering**: Continuous `SpeechRecognition` with pause recovery (brief pauses never cut you off or auto-submit), live interim + final transcript preview, and an explicit **"I'm done answering"** button.
- **Seamless Text Fallback**: Automatically surfaces the text composer when microphone permission is denied or when the browser does not support speech recognition, with a clear browser compatibility notice and privacy disclosure.
- **Swappable Architecture**: All browser speech calls sit behind `VoiceProvider` (`src/lib/voice/types.ts`, instantiated in `src/lib/voice/index.ts`), so swapping in the Gemini Live API later requires no UI changes.

### Phase 4: Live Coding Mode (Technical Rounds Only)
- **Original, Server-Verified Problems**: Generates an original Python problem calibrated to company, role, and level (never copied from LeetCode) along with a reference solution and hidden test suite. Before showing the problem, the server runs the reference solution against 100% of visible and hidden tests in Pyodide (retrying up to 2 times if any test fails). Hidden tests and the reference solution stay sealed on the server (`AES-256-GCM`) before scoring.
- **Monaco Python Editor + Pyodide Web Worker**: Runs visible examples (**Run Examples**) and hidden tests (**Submit & Score**) in real Python 3 inside a browser Web Worker with a 5-second timeout (`worker.terminate()`), preserving `stdout` printed before a timeout and displaying syntax/runtime errors and per-test pass/fail results.
- **Interviewer Side Panel (Text + Voice)**: Reuses the Phase 3 voice layer. Answers factual spec clarifying questions directly and uses your latest editor code and run output to ask clarifying and complexity probing questions without giving away the solution.
- **Tiered Progressive Hints**: **Hint 1 (Nudge)** and **Hint 2 (Approach)** adapt to your current code and last run results; **Hint 3 (Near-Solution)** gives a step-by-step blueprint. Every hint revealed is recorded and visibly factored into your technical rubric score.

### Phase 5: Session History, Progress Over Time & Polish
- **Local History (`/history`)**: Saves every session (intake, brief or skip status, plan, transcript, Python code, revealed hints, and rubric feedback) in `localStorage`.
- **Progress Tracking**: Overall rubric score trend chart (SVG) and per-criterion average vs. latest breakdowns across real graded sessions (sample previews excluded), filterable by round type.
- **History Management**: Re-open saved briefs, practice sessions, or feedback reports; delete individual sessions or clear all history with confirmation; export all sessions as JSON.

---

## Setup & Local Development

### Prerequisites
- **Node.js 20.9+** (tested on Node 22)
- A Google Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)

### 1. Clone and install dependencies
```bash
git clone https://github.com/Mai-First/InterBuddy.git
cd InterBuddy
npm install
```

### 2. Configure `.env.local`
```bash
cp .env.example .env.local
```
Edit `.env.local` and paste your Gemini API key (keys stay strictly on the server and are never exposed to the browser):
```env
GEMINI_API_KEY=your_gemini_api_key_here
```

**Model Routing (automatic by default):**
- Leave `GEMINI_MODEL` unset to use automatic task routing:
  - **Research, Scoring, and Coding Problem Generation**: `gemini-3.5-flash` with automatic fallback to `gemini-3.5-flash-lite` on HTTP 503 / overload errors.
  - **Interview Turns, Plans, Coding Chat, and Contextual Hints**: `gemini-3.5-flash-lite` for fast conversational latency (with fallback to `gemini-3.5-flash`).
- Set `GEMINI_MODEL=<model-name>` in `.env.local` if you want to override all routes with a single model.

### 3. Build and start
```bash
npm run build
npm start
```
Then open `http://localhost:3000` in your browser.

For local development with hot reload:
```bash
npm run dev
```

---

## Google Search Grounding & API Billing

Generating a citation-backed Research Brief uses Gemini's Google Search grounding tool (`tools: [{ googleSearch: {} }]`), which requires a **paid-tier (billing-enabled) Gemini API key**. Free-tier API keys will receive a quota error (`SEARCH_QUOTA_EXCEEDED`) on the research step.

- See Google's official [Gemini API Pricing & Grounding](https://ai.google.dev/gemini-api/docs/pricing) page for current tier and grounding details.
- **Skip-Research Fallback**: If your key does not have Search grounding quota (or you hit a quota limit), click **Skip research and practice anyway** on the error banner (or **Skip research** on the intake form). InterBuddy will take you straight to Mock Interview Planning, Voice/Text Practice, Live Coding, and Scoring using only your intake details, with a persistent notice that no company research was used and zero ungrounded claims about the company.

---

## Sample Data Mode (No API Key Required)

Sample Data Mode is **OFF by default**. To walk through the UI without configuring a Gemini API key:
```bash
INTERBUDDY_SAMPLE_MODE=1 npm start
```
In Sample Data Mode:
- Every page displays a persistent **SAMPLE DATA MODE** banner.
- Briefs use `[SAMPLE DATA]` placeholders and RFC 2606 `.example.invalid` URLs (zero real company claims).
- Feedback displays **`SAMPLE, not graded`** with no numeric `/4` scores and is excluded from History progress charts.

---

## Deploying to Firebase App Hosting

InterBuddy includes an [`apphosting.yaml`](apphosting.yaml) configured for [Firebase App Hosting](https://firebase.google.com/docs/app-hosting/configure) (`minInstances: 0`, `maxInstances: 1`, `cpu: 1`, `memoryMiB: 2048` for server-side Pyodide verification, and `GEMINI_API_KEY` injected at runtime from Cloud Secret Manager).

1. **Create a Firebase project (Blaze plan)** and connect your GitHub repository in **Firebase Console > App Hosting > Create backend**.
2. **Store your Gemini API key in Cloud Secret Manager** under the secret name `gemini-api-key` and grant your backend access:
   ```bash
   firebase apphosting:secrets:set gemini-api-key
   firebase apphosting:secrets:grantaccess gemini-api-key --backend=<BACKEND_ID>
   ```
3. **Push to your connected branch** to trigger a build and rollout. Do not commit `.env.local`; `next build` requires no API key, `GEMINI_API_KEY` is injected strictly at runtime, and Sample Data Mode remains off by default.
4. **Built-in demo rate limit**: Every Gemini-backed API route enforces an in-memory per-IP limit of **40 Gemini calls per IP per hour** (matching `maxInstances: 1`), returning HTTP `429` with a friendly *"Demo limit reached, try again later."* notice in the UI. You can adjust the cap with the optional `GEMINI_RATE_LIMIT_PER_HOUR` environment variable.

---

## Voice Mode Browser Support

Voice Mode uses the browser's built-in Web Speech API (`SpeechSynthesis` + `SpeechRecognition` / `webkitSpeechRecognition`):
- **Supported for microphone speech recognition**: **Chrome**, **Edge**, and **Safari**.
- **Not currently supported for speech recognition**: **Firefox** (automatically surfaces a browser compatibility notice and full text answer fallback so you can still practice seamlessly).

---

## Privacy

- **No accounts, no backend database, no third-party analytics.**
- All sessions (intake fields, research briefs, transcripts, Python code, revealed hints, and rubric reports) are stored exclusively in your own browser's `localStorage` (`interbuddy:sessions:v1`). You can delete individual sessions or clear all history anytime from `/history`.
- **External services used**:
  1. **Google Gemini API**: Your server-side Next.js routes send your intake context, interview messages, code, and test outputs to the Gemini API using your own `GEMINI_API_KEY`.
  2. **Browser Speech Recognition (optional, Voice Mode only)**: When you click **Start Speaking**, your browser's built-in speech recognition service may send microphone audio to your browser vendor (such as Google in Chrome, Apple in Safari, or Microsoft in Edge) to transcribe speech. You can switch to typed answers anytime.

---

## Known Limitations

- **Browser-local persistence**: Sessions live in `localStorage` per browser profile; clearing browser site data removes saved sessions unless you export JSON from `/history`.
- **Python standard library only**: In-browser Pyodide execution supports Python 3 standard library modules (no third-party pip packages inside the coding sandbox).
- **Monaco Editor assets**: `@monaco-editor/react` loads Monaco editor scripts from its default CDN when online; a **Plain text editor** toggle is available directly in the editor toolbar if you are offline or prefer a lightweight textarea.
- **Practice estimates only**: Scores are practice coaching estimates based on public information and rubric heuristics, not how any company actually evaluates candidates.

---

## Project Structure

```text
interbuddy/
├── .env.example                       # Documented env vars (GEMINI_API_KEY, optional GEMINI_MODEL)
├── apphosting.yaml                    # Firebase App Hosting config (Secret Manager + Cloud Run)
├── docs/
│   ├── DEVLOG.md                      # Phase-by-phase build & verification log
│   └── screenshot-coding.png          # README screenshot
├── public/
│   └── pyodide-worker.js              # Module Web Worker running Python 3 via Pyodide
└── src/
    ├── app/
    │   ├── page.tsx                   # Intake Form
    │   ├── history/page.tsx           # Session History & Progress Over Time
    │   ├── session/[id]/
    │   │   ├── brief/page.tsx         # Research Brief (or Skip notice) + Plan & Mode Selection
    │   │   ├── interview/page.tsx     # Text & Voice Mock Interview
    │   │   ├── coding/page.tsx        # Live Coding Mode (Technical rounds only)
    │   │   └── feedback/page.tsx      # Evidence-based Rubric Scoring & Grounded Rewrite
    │   └── api/
    │       ├── mode/route.ts          # Sample mode status flag
    │       ├── research/route.ts      # Two-pass Google Search grounding + citation verifier
    │       ├── plan/route.ts          # Tailored persona & 4-6 interview questions
    │       ├── interview/turn/route.ts# Live conversational follow-up loop
    │       ├── score/route.ts         # Behavioral & Technical rubric scoring + floor guards
    │       ├── pyodide/[...asset]/    # Local Pyodide WASM/stdlib streamer with Content-Length
    │       └── coding/
    │           ├── problem/route.ts   # Original problem generation + server Pyodide verifier
    │           ├── hint/route.ts      # Contextual Hint 1/2 & tiered Hint 3 from sealed vault
    │           ├── chat/route.ts      # Technical interviewer side-panel Q&A
    │           └── hidden-tests/      # Unseals hidden tests strictly at Submit & Score time
    ├── prompts/                       # Standalone, tunable Gemini prompt files
    │   ├── research-brief.ts
    │   ├── interview-plan.ts
    │   ├── interviewer-turn.ts
    │   ├── coding-problem.ts
    │   ├── coding-interviewer.ts
    │   ├── scoring-behavioral.ts
    │   └── scoring-technical.ts
    ├── lib/
    │   ├── gemini/                    # Server-only Gemini client, task routing, 503 fallback, grounding
    │   ├── rate-limit/                # In-memory per-IP sliding-window rate limiter (40 calls/IP/hr)
    │   ├── coding/                    # Server Pyodide verifier & AES-256-GCM sealed problem vault
    │   ├── pyodide/                   # Browser Web Worker runner with 5s timeout & live stdout
    │   ├── voice/                     # Swappable VoiceProvider interface + Web Speech API v1
    │   ├── scoring/                   # Deterministic scoring guards (empty/trivial/gibberish)
    │   ├── text/                      # AI output em-dash sanitizer
    │   ├── storage/                   # Versioned localStorage CRUD & JSON export
    │   └── types/                     # Shared TypeScript interfaces & Zod schemas
    └── components/                    # Accessible UI components per feature
```

See [docs/DEVLOG.md](docs/DEVLOG.md) for the full phase-by-phase engineering and verification log.

---

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
