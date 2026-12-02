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
GEMINI_MODEL=gemini-2.5-flash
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
Open `http://localhost:3000` in your regular browser and click through:
1. Intake Form (`/`)
2. Research Brief + Mock Interview Plan (`/session/<id>/brief`)
3. Text Mock Interview with follow-ups & timer (`/session/<id>/interview`)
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
- **Verified**: Manually verified in the preview side panel (Internship/Behavioral selection, empty-submit validation alerts, filled-submit `GEMINI_API_KEY` error banner) plus `tsc --noEmit`, `npm run lint`, `npm run build` (`--webpack`), grounding unit test, and Playwright E2E checks.
- **Decisions**: Used `/home/antigravity/interbuddy`, Tailwind CSS v4, Webpack bundler (`@tailwindcss/postcss`), `blob:`-only `History` guard in `layout.tsx` (strict no-op on normal `http:`/`https:` hosting), normalized non-slash `blob:` pathnames in `SiteHeader.tsx` + `suppressHydrationWarning` on `<html>` (fixing React `#418`), and a two-step server grounding pipeline.
- **Known issues**: `/debug/hydration` kept temporarily as diagnostic evidence; will remove during Phase 5 polish.

---

## Phase 2: Text-Only Mock Interview + Scoring (BUILT & AUTOMATED-VERIFIED; NEEDS MANUAL CLICK-THROUGH IN A NORMAL BROWSER)
- **Status**: **Not yet approved** — manual testing in the Antigravity side panel could not get past Intake -> Brief due to the side-panel `blob:` navigation & per-load origin limitations above. **Needs a full manual click-through in a normal browser** before moving to Phase 3.
- **Built**:
  - Extended shared types and Zod schemas (`src/lib/types/interview.ts`) with `z.config({ jitless: true })` and `NAVIGATION_TIMEOUT` error code.
  - Added 4 standalone tunable prompt files in `src/prompts/`: `interview-plan.ts`, `interviewer-turn.ts`, `scoring-behavioral.ts`, and `scoring-technical.ts`.
  - Built 3 server-only API routes (`POST /api/plan`, `POST /api/interview/turn`, `POST /api/score`) plus `GET /api/mode`.
  - Built UI components and routes: `MockInterviewPlanPanel.tsx` on `/session/[id]/brief`, `MockInterviewView.tsx` at `/session/[id]/interview`, `FeedbackReportView.tsx` at `/session/[id]/feedback`, and `SampleModeBanner.tsx`.
  - Added opt-in Sample Data Mode (`INTERBUDDY_SAMPLE_MODE=1`, OFF by default): persistent **SAMPLE DATA MODE** banner on every page, sample-specific loading text (`"Loading sample interview brief (Sample Data Mode, no live search)..."` / `"Loading sample data..."`), `[SAMPLE DATA]` prefixed placeholders, and RFC 2606 `.example.invalid` fake URLs (zero real company claims or fake links to real sites).
  - Added 15-second navigation timeout guard in `IntakeForm.tsx` showing a clear error banner with retry instead of spinning forever.
  - Removed all em dashes from user-facing UI text.
- **Verified**:
  - `npx tsc --noEmit`, `npm run lint`, and `npm run build` (`--webpack`) passed with zero errors and zero warnings.
  - Default OFF mode verified (`INTERBUDDY_SAMPLE_MODE` unset): `GET /api/mode` returns `{"sampleMode":false}` and `POST /api/research` returns `503 MISSING_API_KEY`.
  - Live `INTERBUDDY_SAMPLE_MODE=1` Playwright E2E walkthrough verified end to end on `http://localhost:3000` (zero route stubs): persistent banner on all 4 pages, sample-specific loading copy, 15s navigation-timeout error + retry guard, `[SAMPLE DATA]` brief with `.example.invalid` links, 4-question plan + persona, multi-turn text interview echoing candidate answers and advancing questions, 6-criterion feedback report quoting candidate answers + Top 3 improvements + grounded rewrite + mandatory disclaimer, zero page/console/`#418` errors.
- **Decisions**:
  - Auto-selects Technical rubric for `round === "technical"` and Behavioral rubric for other rounds.
  - Preview server left running on port 3000 with `INTERBUDDY_SAMPLE_MODE=1`.
- **Known issues**: Phase 2 still requires a full manual click-through in a normal browser due to the preview side-panel limitations documented above. Stopped here; Phase 3 has not started.
