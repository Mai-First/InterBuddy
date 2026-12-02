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

## Phase 3: Voice Mode (APPROVED)
- **Verified & Approved**: Tested live by Mai on Mac with her real microphone in Chrome (spoken questions, live captions, Repeat Question, mic listening + pause tolerance + explicit `"I'm done answering"` submit, contextual follow-ups, text fallback, and direct `"you"` feedback).

---

## Phase 4: Coding Mode — Technical Rounds Only (BUILT & LIVE-VERIFIED; AWAITING HANDS-ON REVIEW BEFORE PHASE 5)
- **Status**: Built and verified with Playwright + real Pyodide Web Worker + live Gemini problem generation and 5-case technical scoring; awaiting Mai's hands-on review before starting Phase 5.
- **Built**:
  - **Runtime original problem generation + server-side Pyodide verification** (`src/prompts/coding-problem.ts`, `src/lib/coding/server-pyodide.ts`, `src/lib/coding/vault.ts`, `src/app/api/coding/problem/route.ts`):
    - Strictly restricted to `intake.round === "technical"` (returns HTTP 400 on API and blocks non-technical sessions in UI).
    - Generates an original Python problem tailored to company, role, and level (never copied from LeetCode/HackerRank) alongside a reference solution, visible tests, hidden tests, and 3 tiered hints.
    - Before returning any problem, verifies the reference solution against 100% of visible and hidden tests inside server-side Pyodide (with instruction-step infinite-loop protection), automatically regenerating up to 2 retries on any mismatch.
    - Seals `hiddenTests`, unrevealed `hints`, and `referenceSolution` on the server via AES-256-GCM (`problemToken`). `referenceSolution` NEVER leaves the server; `hiddenTests` are only unsealed at Submit & Score time via `POST /api/coding/hidden-tests`.
  - **Monaco Python Editor + Pyodide Web Worker** (`src/components/CodingInterviewView.tsx`, `src/app/session/[id]/coding/page.tsx`, `public/pyodide-worker.js`, `src/lib/pyodide/runner.ts`, `src/app/api/pyodide/[...asset]/route.ts`):
    - Serves whitelisted Pyodide runtime assets locally from `node_modules/pyodide/` with `Content-Length` headers for real byte-level download progress on slow connections, plus clear error banner and **Retry Python** recovery if loading fails.
    - Runs both **Run Examples** (visible tests) and **Submit & Score** (hidden tests) inside a module Web Worker with a hard 5-second timeout (`worker.terminate()`) so infinite loops never freeze the browser tab.
    - Displays captured `stdout`, syntax/runtime/timeout errors, and per-test pass/fail results.
  - **Interviewer Side Panel (Text + Voice)** (`src/prompts/coding-interviewer.ts`, `src/app/api/coding/chat/route.ts`):
    - Reuses Phase 3's `VoiceProvider` (`createVoiceProvider()`) alongside text chat.
    - Reads the user's latest editor code, Run Examples results, and revealed hints to ask clarifying and probing questions without giving away the solution.
  - **Tiered Progressive Hints** (`src/app/api/coding/hint/route.ts`):
    - Three progressive tiers (`Hint 1: Nudge`, `Hint 2: Approach`, `Hint 3: Near-Solution`), each recorded and visibly factored into technical rubric scoring.
  - **Technical Rubric Scoring & Deterministic Empty/Starter Guard** (`src/lib/scoring/guards.ts`, `src/prompts/scoring-technical.ts`, `src/app/api/score/route.ts`, `src/components/FeedbackReportView.tsx`):
    - Detects empty, untouched starter code, or trivial stubs (`pass`, `return None/0/[]`, comments/docstrings only) with no explanation and deterministically scores `1/4` on every criterion.
    - Calibrates hidden-test pass rates, brute-force vs optimal complexity, and hint penalties in second person (`"you"`) with zero em dashes, and renders the per-test hidden results breakdown on `/session/[id]/feedback`.
- **Verified**:
  - `npx tsc --noEmit`, `npm run lint`, `npm run build` (`--webpack`), and zero-em-dash checks passed cleanly.
  - **Server Pyodide retry verified live**: Attempt 1 failed `6/7` in server Pyodide -> automatically regenerated on Attempt 2 (`"Merchant Risk Window Flagging Engine"`, 3 visible + 6 hidden tests, 9/9 passed), with zero secret leakage (`referenceSolution`/`hiddenTests`/`progressiveHints` absent from client response).
  - **Playwright Browser E2E verified**: non-technical block on API + UI, Pyodide load failure banner + Retry recovery, slow-connection progress bar (`8%` -> `Python Ready`), Monaco editor mount, 5-second infinite-loop worker termination + post-timeout recovery, `stdout` + per-test `FAIL` output, Tier 1 Hint reveal, live Interviewer text + voice turns, and full browser **Submit & Score** -> `/feedback` (`1.7/4.0`, zero page errors).
  - **Live-Gemini 5-case Coding Scoring Eval (`gemini-3.5-flash`)**:
    - 1) Correct optimal (5/5 hidden, 0 hints): `[3, 4, 4, 4, 3, 3]` -> **3.5/4**
    - 2) Brute-force correct (5/5 hidden, 0 hints): `[2, 2, 4, 3, 3, 3]` -> **2.8/4**
    - 3) Wrong solution (1/5 hidden, 0 hints): `[1, 1, 1, 1, 2, 1]` -> **1.2/4**
    - 4) Empty starter code, no chat (0/5 hidden, 0 hints): `[1, 1, 1, 1, 1, 1]` -> **1.0/4** *(deterministic guard)*
    - 5) Heavy hint use (5/5 hidden, 3/3 hints): `[2, 2, 4, 1, 4, 2]` -> **2.5/4**
- **Stopped here**: Phase 5 (History, Polish & README) has NOT started.
