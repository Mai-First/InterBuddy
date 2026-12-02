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

## Phase 4: Coding Mode (Technical Rounds Only) (APPROVED)
- **Verified & Approved**: Tested live in Chrome on Mac (Stripe, New Grad, skip-research path): problem generated & Pyodide-verified, infinite loop timed out cleanly and worker auto-restarted, `stdout` and per-example expected vs actual rendered, interviewer referenced user code, hint counter worked, 6/6 hidden tests passed, scored 3.3/4.
- **Post-approval polish completed alongside Phase 5**:
  1. **Direct factual spec answers**: `src/prompts/coding-interviewer.ts` now instructs the interviewer to answer factual clarifying questions about the specification and constraints directly (deflecting Socratically ONLY on approach/solution questions), and `src/prompts/coding-problem.ts` explicitly enforces that no hidden test may contradict any stated constraint.
  2. **Contextual Hint 1 & Hint 2**: `POST /api/coding/hint` now accepts the user's current code, last Run Examples results, errors, and stdout so Hint 1 (Nudge) and Hint 2 (Approach) adapt to what the user has already implemented and target their real bug or missing rule without repeating completed work or giving away the solution.
  3. **Pre-timeout stdout preserved**: `public/pyodide-worker.js` streams `stdout` chunks live to `PyodideWorkerRunner` (`src/lib/pyodide/runner.ts`) with a safety cap so any `print()` output produced before a 5-second infinite-loop timeout is preserved and shown alongside the timeout message.
  4. **Consistent Enter / Shift+Enter**: Both Text Interview (`MockInterviewView.tsx`) and Coding Chat (`CodingInterviewView.tsx`) now send on `Enter`, insert a newline on `Shift+Enter`, and show a visible keyboard hint.
  5. **Target-level coaching calibration**: `scoring-behavioral.ts` and `scoring-technical.ts` calibrate scoring and improvement advice strictly to the user's selected experience level (`Internship`, `New Grad / Entry-Level`, or `Experienced / Industry`), never comparing Intern/New Grad candidates to a "senior bar".
  6. **Tighter Intern / New Grad coding problem scope**: `src/prompts/coding-problem.ts` caps Internship specs to ~20 to 30 min (1 core rule + <=1 edge condition) and New Grad specs to ~30 to 40 min (1 core rule + <=2 clear sub-rules).

---

## Phase 5: History, Accessibility/Mobile Polish, Cleanup & Public README (BUILT & VERIFIED)
- **Built**:
  - **Session History & Progress Over Time** (`src/app/history/page.tsx`, `src/components/HistoryView.tsx`, `src/lib/storage/sessions.ts`):
    - Lists all locally saved sessions with intake metadata, brief/skip status, mode, hidden tests/hints summary, and quick links to Brief, Practice/Coding, and Feedback.
    - Clean SVG **Score Progress Over Time** line chart and **Per-Criterion Average vs Latest** breakdown computed strictly from real graded sessions (excluding ungraded Sample Mode previews), filterable by round type.
    - Individual session delete with inline confirmation, **Clear All** with explicit confirmation dialog, and JSON export.
    - Added **History** link in `SiteHeader.tsx` and "View all history" link on `IntakeForm.tsx`.
  - **Accessibility, Contrast & Mobile Polish**:
    - Darkened `--ink-muted` (`#5c5c66`) and input placeholder (`#6b7280`) in `src/app/globals.css` for WCAG AA >= 4.5:1 contrast across all surfaces.
    - Added `tabIndex={-1}` on `<main id="main-content">` for clean Skip-to-main-content focus management, responsive mobile header layout, and verified zero horizontal overflow at `375px` viewport width.
  - **Removed Preview Debug Code**: Deleted `src/app/debug/hydration/page.tsx`, `src/app/api/debug/hydration-log/route.ts`, and `public/debug-external.js` so no diagnostic scaffolding ships.
  - **Documentation & License**: Moved `MORNING_REPORT.md` to `docs/DEVLOG.md`, saved `docs/screenshot-coding.png`, wrote public-ready `README.md`, and added the MIT `LICENSE` (`Copyright (c) 2026 Mai First`).
- **Verified**:
  - `npm run build` (`--webpack`), `npx tsc --noEmit`, `npm run lint`, and zero-em-dash grep passed cleanly.
  - Live API + Playwright E2E verified: 404 on removed debug paths, direct factual spec answer, concise New Grad problem + contextual Hint 1, New Grad level calibration, pre-timeout `stdout` preservation, `Enter`/`Shift+Enter` across Coding Chat & Text Interview, History chart/criteria/filter/delete/clear-all, and `375px` mobile layout with zero horizontal overflow.

---

## Production Deployment: Firebase App Hosting (Standalone Output)
- **Production Architecture**: Production runs on **Firebase App Hosting** (`apphosting.yaml`: Cloud Run with `minInstances: 0`, `maxInstances: 1`, `cpu: 1`, `memoryMiB: 2048`, `GEMINI_API_KEY` from Cloud Secret Manager `gemini-api-key` at `RUNTIME`, plus in-memory 40 calls/IP/hour Gemini rate limiting).
- **Next.js Standalone Output + Pyodide File Tracing**:
  - Firebase App Hosting builds Next.js with `output: "standalone"`, where default JS dependency tracing only copies Pyodide's JS entrypoints and omits its non-JS runtime data files (`pyodide.asm.wasm`, `pyodide.asm.mjs`, `python_stdlib.zip`, `pyodide-lock.json`).
  - `next.config.ts` declares `outputFileTracingIncludes` for `/api/pyodide/[...asset]`, `/api/coding/problem`, and `/api/coding/hidden-tests` including `./node_modules/pyodide/**/*`, and supports `NEXT_OUTPUT_STANDALONE=1` to reproduce the exact standalone layout locally (`node .next/standalone/server.js`).
  - `src/lib/coding/server-pyodide.ts` pre-flight verifies required Pyodide runtime assets before invoking `loadPyodide()` (preventing Emscripten `ENOENT` `unhandledRejection` crashes) and surfaces typed `PyodideRuntimeError` failures in `/api/coding/problem` as HTTP `503` (`"Python runtime unavailable on server"`) instead of a misleading Gemini API error.
