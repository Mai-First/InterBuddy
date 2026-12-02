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
GEMINI_MODEL=gemini-3.5-flash-lite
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
2. Research Brief (or Skip Research notice) + Mock Interview Plan (`/session/<id>/brief`)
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

## Phase 2: Text-Only Mock Interview + Scoring (BUILT & LIVE-GEMINI VERIFIED; AWAITING USER REVIEW BEFORE PHASE 3)
- **Status**: Live Gemini evaluation and skip-research UX fixes complete; awaiting user review before starting Phase 3.
- **Built & Fixed in this round**:
  - **Default Gemini model updated to `gemini-3.5-flash-lite`** (`src/lib/gemini/client.ts`, `.env.example`): `gemini-2.5-flash` returned `404 NOT_FOUND` (deprecated for new keys) and `gemini-3.5-flash` hit `503 UNAVAILABLE` high-demand errors; `gemini-3.5-flash-lite` is fast (~0.5s/call) and reliable across plan, follow-up, and scoring routes.
  - **Sample Mode ungraded fix** (`src/lib/sample/data.ts`, `FeedbackReportView.tsx`, `MockInterviewPlanPanel.tsx`): Sample feedback now sets `isSampleData: true` and renders `"SAMPLE, not graded"` with zero numeric `/4` scores, and sample follow-ups vary per question index and round type.
  - **Deterministic scoring guards & calibration** (`src/lib/scoring/guards.ts`, `src/app/api/score/route.ts`, `src/prompts/scoring-behavioral.ts`, `src/prompts/scoring-technical.ts`): Empty, one-word/ultra-short, symbol-only, and keyboard-mash gibberish responses deterministically score `1/4` on every criterion with clear rationales; scoring temperature lowered to `0.05` with zero-leniency off-topic instructions.
  - **Accurate Search grounding quota UX & honest skip-research fallback** (`src/app/api/research/route.ts`, `ErrorBanner.tsx`, `IntakeForm.tsx`, `ResearchBriefView.tsx`, `MockInterviewView.tsx`, `FeedbackReportView.tsx`):
    - When Google Search grounding returns `RESOURCE_EXHAUSTED`/quota errors, the API returns `SEARCH_QUOTA_EXCEEDED` explaining that Google Search research is unavailable on the API key's current quota (billing or later reset), instead of `"wait ~30 seconds"`.
    - `ErrorBanner` now auto-scrolls into view and receives keyboard focus (`tabIndex={-1}`) on failure.
    - Added `"Skip research and practice anyway"` fallback going straight to the mock interview plan using only intake and personalization fields, with a persistent notice across Brief/Plan, Interview, and Feedback pages and zero ungrounded company claims.
- **Verified**:
  - `npx tsc --noEmit`, `npm run lint`, `npm run build` (`--webpack`), and zero-em-dash grep passed cleanly.
  - **Live Gemini 5-case behavioral evaluation** (`gemini-3.5-flash-lite`, `sampleMode: false`):
    - A) Strong STAR: `[4, 4, 4, 4, 4, 4]` (Overall `4.0/4`)
    - B) Vague one-liner: `[1, 1, 1, 1, 1, 2]` (Overall `1.2/4`)
    - C) Keyboard mash: `[1, 1, 1, 1, 1, 1]` (Overall `1.0/4`, deterministic guard)
    - D) Off-topic: `[1, 1, 1, 1, 1, 1]` (Overall `1.0/4`, model zero-leniency)
    - E) One-word (`"idk"`): `[1, 1, 1, 1, 1, 1]` (Overall `1.0/4`, deterministic guard)
    - E2) Empty/blank: `[1, 1, 1, 1, 1, 1]` (Overall `1.0/4`, deterministic guard)
    - Follow-ups differed per question and directly referenced each candidate answer.
  - **Live skip-research E2E walkthrough**: Verified end to end with real Gemini API (Search quota banner focused & scrolled -> `"Skip research and practice anyway"` -> persistent notice, zero ungrounded brief sections -> live Plan -> live Interview follow-up -> live Scoring).
- **Known issues**: Free-tier Gemini API keys do not include Google Search grounding quota (`429 RESOURCE_EXHAUSTED`), so full company research briefs require a billing-enabled key or quota reset; the skip-research fallback unblocks end-to-end interview practice immediately. Stopped here; Phase 3 has not started.
