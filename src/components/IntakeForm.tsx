"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Loader2,
  Search,
} from "lucide-react";
import { ErrorBanner } from "@/components/ErrorBanner";
import { useSampleMode } from "@/lib/sample/use-sample-mode";
import {
  createSession,
  getServerSessionsSnapshot,
  listSessions,
  subscribeSessions,
} from "@/lib/storage/sessions";
import {
  INTERVIEW_LEVELS,
  INTERVIEW_ROUNDS,
  IntakeSchema,
  LEVEL_LABELS,
  ROUND_LABELS,
  type ApiErrorPayload,
  type InterviewLevel,
  type InterviewRound,
  type ResearchBrief,
} from "@/lib/types/interview";

const emptySubscribe = () => () => {};
let cachedDefaultDate: string | null = null;

function getClientDefaultInterviewDate(): string {
  if (!cachedDefaultDate) {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    cachedDefaultDate = date.toISOString().slice(0, 10);
  }
  return cachedDefaultDate;
}

interface FieldErrors {
  company?: string;
  roleTitle?: string;
  interviewDate?: string;
}

const NAVIGATION_TIMEOUT_MS = 15000;

export function IntakeForm() {
  const router = useRouter();
  const sampleMode = useSampleMode();

  const defaultInterviewDate = useSyncExternalStore(
    emptySubscribe,
    getClientDefaultInterviewDate,
    () => ""
  );

  const [company, setCompany] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [level, setLevel] = useState<InterviewLevel>("new_grad");
  const [round, setRound] = useState<InterviewRound>("technical");
  const [customInterviewDate, setCustomInterviewDate] = useState<string | null>(
    null
  );
  const interviewDate = customInterviewDate ?? defaultInterviewDate;

  const [showOptional, setShowOptional] = useState(false);
  const [jobDescription, setJobDescription] = useState("");
  const [resume, setResume] = useState("");
  const [focusAreas, setFocusAreas] = useState("");
  const [nervousAbout, setNervousAbout] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [apiError, setApiError] = useState<ApiErrorPayload | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingBriefUrl, setPendingBriefUrl] = useState<string | null>(null);

  const navTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  const allSessions = useSyncExternalStore(
    subscribeSessions,
    listSessions,
    getServerSessionsSnapshot
  );
  const recentSessions = allSessions.slice(0, 4);

  const optionalFilledCount = [
    jobDescription,
    resume,
    focusAreas,
    nervousAbout,
  ].filter((v) => v.trim().length > 0).length;

  function navigateToBrief(briefUrl: string) {
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
    }
    setApiError(null);
    setPendingBriefUrl(briefUrl);
    setIsSubmitting(true);

    navTimerRef.current = window.setTimeout(() => {
      navTimerRef.current = null;
      setIsSubmitting(false);
      setApiError({
        code: "NAVIGATION_TIMEOUT",
        message:
          "Your brief was saved locally, but navigating to the brief page did not complete within 15 seconds. Click Try again below or open it from Recent local briefs.",
      });
    }, NAVIGATION_TIMEOUT_MS);

    try {
      router.push(briefUrl);
    } catch {
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
      setIsSubmitting(false);
      setApiError({
        code: "NAVIGATION_TIMEOUT",
        message:
          "Your brief was saved locally, but client-side navigation failed. Click Try again below or open it from Recent local briefs.",
      });
    }
  }

  async function runResearch() {
    setApiError(null);
    setPendingBriefUrl(null);

    const candidate = {
      company,
      roleTitle,
      level,
      round,
      interviewDate,
      jobDescription,
      resume,
      focusAreas,
      nervousAbout,
    };

    const parsed = IntakeSchema.safeParse(candidate);
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "company" || key === "roleTitle" || key === "interviewDate") {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const payload: ApiErrorPayload =
          data && typeof data === "object" && "code" in data && "message" in data
            ? (data as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not generate the research brief. Please try again.",
              };
        setApiError(payload);
        setIsSubmitting(false);
        return;
      }

      const brief = (data as { brief?: ResearchBrief })?.brief;
      if (!brief) {
        setApiError({
          code: "PARSE_ERROR",
          message: "Received an unexpected empty response from the server.",
        });
        setIsSubmitting(false);
        return;
      }

      const session = createSession(parsed.data, brief);
      navigateToBrief(`/session/${session.id}/brief`);
    } catch {
      setApiError({
        code: "UPSTREAM_ERROR",
        message:
          "Network error while contacting the server. Check your connection and try again.",
      });
      setIsSubmitting(false);
    }
  }

  function handleSkipResearchAndPractice() {
    setApiError(null);
    setPendingBriefUrl(null);

    const candidate = {
      company,
      roleTitle,
      level,
      round,
      interviewDate,
      jobDescription,
      resume,
      focusAreas,
      nervousAbout,
    };

    const parsed = IntakeSchema.safeParse(candidate);
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "company" || key === "roleTitle" || key === "interviewDate") {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    const session = createSession(parsed.data, undefined, {
      researchSkipped: true,
      researchSkippedReason:
        apiError?.code === "SEARCH_QUOTA_EXCEEDED"
          ? "Google Search research was unavailable on this API key's current quota."
          : "Public company research was skipped.",
    });
    navigateToBrief(`/session/${session.id}/brief`);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runResearch();
  }

  return (
    <div className="space-y-10">
      <form
        id="interview-intake-form"
        onSubmit={handleSubmit}
        noValidate
        className="ib-card p-6 sm:p-8 space-y-8"
      >
        {/* Primary interview details */}
        <section aria-labelledby="intake-essentials-heading" className="space-y-6">
          <div className="border-b border-[var(--border-hairline)] pb-4">
            <h2
              id="intake-essentials-heading"
              className="text-lg font-semibold text-[var(--ink-primary)]"
            >
              Interview details
            </h2>
            <p className="text-sm text-[var(--ink-secondary)] mt-1">
              We&apos;ll search official company prep guides, recent Reddit threads,
              and candidate write-ups for this exact round.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label
                htmlFor="intake-company"
                className="block text-sm font-medium text-[var(--ink-primary)]"
              >
                Company <span className="text-[var(--danger-ink)]">*</span>
              </label>
              <input
                id="intake-company"
                name="company"
                type="text"
                required
                autoComplete="organization"
                placeholder="e.g., Stripe, Google, Figma, McKinsey"
                value={company}
                onChange={(e) => {
                  setCompany(e.target.value);
                  if (fieldErrors.company) {
                    setFieldErrors((prev) => ({ ...prev, company: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.company)}
                aria-describedby={
                  fieldErrors.company ? "intake-company-error" : undefined
                }
                className="ib-input"
              />
              {fieldErrors.company && (
                <p
                  id="intake-company-error"
                  role="alert"
                  className="text-xs text-[var(--danger-ink)] font-medium"
                >
                  {fieldErrors.company}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="intake-role"
                className="block text-sm font-medium text-[var(--ink-primary)]"
              >
                Role title <span className="text-[var(--danger-ink)]">*</span>
              </label>
              <input
                id="intake-role"
                name="roleTitle"
                type="text"
                required
                placeholder="e.g., Software Engineer, Product Manager"
                value={roleTitle}
                onChange={(e) => {
                  setRoleTitle(e.target.value);
                  if (fieldErrors.roleTitle) {
                    setFieldErrors((prev) => ({ ...prev, roleTitle: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.roleTitle)}
                aria-describedby={
                  fieldErrors.roleTitle ? "intake-role-error" : undefined
                }
                className="ib-input"
              />
              {fieldErrors.roleTitle && (
                <p
                  id="intake-role-error"
                  role="alert"
                  className="text-xs text-[var(--danger-ink)] font-medium"
                >
                  {fieldErrors.roleTitle}
                </p>
              )}
            </div>
          </div>

          {/* Level selector */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-[var(--ink-primary)]">
              Experience level <span className="text-[var(--danger-ink)]">*</span>
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {INTERVIEW_LEVELS.map((lvl) => {
                const selected = level === lvl;
                return (
                  <label
                    key={lvl}
                    htmlFor={`intake-level-${lvl}`}
                    className={`flex items-center justify-center text-center px-3.5 py-2.5 rounded-xl border text-sm font-medium cursor-pointer transition-all ${
                      selected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] shadow-2xs"
                        : "border-[var(--border-strong)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <input
                      id={`intake-level-${lvl}`}
                      type="radio"
                      name="level"
                      value={lvl}
                      checked={selected}
                      onChange={() => setLevel(lvl)}
                      className="sr-only"
                    />
                    {LEVEL_LABELS[lvl]}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Interview round selector */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-[var(--ink-primary)]">
              Interview round <span className="text-[var(--danger-ink)]">*</span>
            </legend>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {INTERVIEW_ROUNDS.map((rnd) => {
                const selected = round === rnd;
                return (
                  <label
                    key={rnd}
                    htmlFor={`intake-round-${rnd}`}
                    className={`flex items-center justify-center text-center px-3 py-2.5 rounded-xl border text-sm font-medium cursor-pointer transition-all ${
                      selected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] shadow-2xs"
                        : "border-[var(--border-strong)] bg-white text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <input
                      id={`intake-round-${rnd}`}
                      type="radio"
                      name="round"
                      value={rnd}
                      checked={selected}
                      onChange={() => setRound(rnd)}
                      className="sr-only"
                    />
                    {ROUND_LABELS[rnd]}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Interview date */}
          <div className="max-w-xs space-y-1.5">
            <label
              htmlFor="intake-date"
              className="flex items-center gap-1.5 text-sm font-medium text-[var(--ink-primary)]"
            >
              <Calendar className="w-4 h-4 text-[var(--ink-muted)]" aria-hidden="true" />
              Interview date <span className="text-[var(--danger-ink)]">*</span>
            </label>
            <input
              id="intake-date"
              name="interviewDate"
              type="date"
              required
              value={interviewDate}
              onChange={(e) => {
                setCustomInterviewDate(e.target.value);
                if (fieldErrors.interviewDate) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    interviewDate: undefined,
                  }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.interviewDate)}
              aria-describedby={
                fieldErrors.interviewDate ? "intake-date-error" : undefined
              }
              className="ib-input font-mono text-sm"
            />
            {fieldErrors.interviewDate && (
              <p
                id="intake-date-error"
                role="alert"
                className="text-xs text-[var(--danger-ink)] font-medium"
              >
                {fieldErrors.interviewDate}
              </p>
            )}
          </div>
        </section>

        {/* Optional personalization disclosure */}
        <section
          aria-labelledby="intake-optional-toggle"
          className="border-t border-[var(--border-hairline)] pt-6"
        >
          <button
            id="intake-optional-toggle"
            type="button"
            aria-expanded={showOptional}
            aria-controls="intake-optional-panel"
            onClick={() => setShowOptional((prev) => !prev)}
            className="w-full flex items-center justify-between gap-3 text-left py-1.5 group cursor-pointer"
          >
            <div>
              <span className="text-sm font-semibold text-[var(--ink-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
                Personalize your brief &amp; practice{" "}
                <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
              </span>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Paste the job description, your resume, focus areas, or what you&apos;re
                most nervous about.
                {optionalFilledCount > 0 && (
                  <span className="ml-2 text-[var(--accent-primary)] font-medium">
                    {optionalFilledCount} added
                  </span>
                )}
              </p>
            </div>
            {showOptional ? (
              <ChevronUp
                className="w-4 h-4 text-[var(--ink-muted)] shrink-0"
                aria-hidden="true"
              />
            ) : (
              <ChevronDown
                className="w-4 h-4 text-[var(--ink-muted)] shrink-0"
                aria-hidden="true"
              />
            )}
          </button>

          {showOptional && (
            <div
              id="intake-optional-panel"
              className="mt-5 space-y-5 pt-2"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <label
                    htmlFor="intake-focus"
                    className="block text-sm font-medium text-[var(--ink-primary)]"
                  >
                    Focus areas
                  </label>
                  <input
                    id="intake-focus"
                    name="focusAreas"
                    type="text"
                    placeholder="e.g., Graphs, distributed systems, leadership stories"
                    value={focusAreas}
                    onChange={(e) => setFocusAreas(e.target.value)}
                    className="ib-input"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="intake-nervous"
                    className="block text-sm font-medium text-[var(--ink-primary)]"
                  >
                    Things I&apos;m nervous about
                  </label>
                  <input
                    id="intake-nervous"
                    name="nervousAbout"
                    type="text"
                    placeholder="e.g., Freezing on follow-ups, rambling past 2 minutes"
                    value={nervousAbout}
                    onChange={(e) => setNervousAbout(e.target.value)}
                    className="ib-input"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="intake-jd"
                  className="block text-sm font-medium text-[var(--ink-primary)]"
                >
                  Job description
                </label>
                <textarea
                  id="intake-jd"
                  name="jobDescription"
                  rows={4}
                  placeholder="Paste the job posting to tailor the prep checklist and upcoming mock questions..."
                  value={jobDescription}
                  onChange={(e) => setJobDescription(e.target.value)}
                  className="ib-input resize-y"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="intake-resume"
                  className="block text-sm font-medium text-[var(--ink-primary)]"
                >
                  Resume (plain text)
                </label>
                <textarea
                  id="intake-resume"
                  name="resume"
                  rows={4}
                  placeholder="Paste your resume text so practice questions can probe your real projects..."
                  value={resume}
                  onChange={(e) => setResume(e.target.value)}
                  className="ib-input resize-y"
                />
              </div>
            </div>
          )}
        </section>

        {apiError && (
          <ErrorBanner
            error={apiError}
            onRetry={() => {
              if (
                apiError.code === "NAVIGATION_TIMEOUT" &&
                pendingBriefUrl
              ) {
                navigateToBrief(pendingBriefUrl);
              } else {
                void runResearch();
              }
            }}
            retryDisabled={isSubmitting}
            secondaryAction={
              apiError.code === "SEARCH_QUOTA_EXCEEDED" ||
              apiError.code === "RATE_LIMITED" ||
              apiError.code === "UPSTREAM_ERROR"
                ? {
                    id: "skip-research-button",
                    label: "Skip research and practice anyway",
                    onClick: handleSkipResearchAndPractice,
                    disabled: isSubmitting,
                  }
                : undefined
            }
          />
        )}

        {/* Submit bar */}
        <div className="border-t border-[var(--border-hairline)] pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div
            aria-live="polite"
            className="text-xs text-[var(--ink-muted)] max-w-md"
          >
            {isSubmitting ? (
              <span className="inline-flex items-center gap-2 text-[var(--accent-primary)] font-medium">
                <Search className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
                {sampleMode
                  ? "Loading sample interview brief (Sample Data Mode, no live search)..."
                  : "Searching official prep guides, Reddit discussions, and interview write-ups via Google Search grounding..."}
              </span>
            ) : sampleMode ? (
              <span>
                Sample Data Mode is on: submitting loads clearly labeled
                placeholder data without searching Google.
              </span>
            ) : (
              <span>
                Every claim in your brief is linked to a verified public source and
                labeled as official or candidate report.
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              id="intake-skip-research-link"
              type="button"
              onClick={handleSkipResearchAndPractice}
              disabled={isSubmitting}
              className="ib-btn-secondary"
            >
              Skip research
            </button>
            <button
              id="intake-submit-button"
              type="submit"
              disabled={isSubmitting}
              className="ib-btn-primary"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  {sampleMode ? "Loading sample data..." : "Researching interview..."}
                </>
              ) : (
                <>
                  Build Research Brief
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* Recent briefs saved locally */}
      {recentSessions.length > 0 && (
        <section aria-labelledby="recent-briefs-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="recent-briefs-heading"
              className="text-sm font-semibold text-[var(--ink-secondary)] uppercase tracking-wider"
            >
              Recent local sessions
            </h2>
            <Link
              href="/history"
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
            >
              View all history ({allSessions.length})
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {recentSessions.map((session) => (
              <Link
                key={session.id}
                href={`/session/${session.id}/brief`}
                className="ib-card p-4 hover:border-[var(--accent-primary)]/50 transition-colors flex items-start justify-between gap-3 group"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-[var(--ink-primary)] group-hover:text-[var(--accent-primary)] transition-colors truncate">
                    {session.intake.company}: {session.intake.roleTitle}
                  </p>
                  <p className="text-xs text-[var(--ink-muted)] mt-1 flex items-center gap-2 flex-wrap">
                    <span>{LEVEL_LABELS[session.intake.level]}</span>
                    <span aria-hidden="true">&middot;</span>
                    <span>{ROUND_LABELS[session.intake.round]}</span>
                    <span aria-hidden="true">&middot;</span>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      {session.intake.interviewDate}
                    </span>
                  </p>
                </div>
                <FileText
                  className="w-4 h-4 text-[var(--ink-muted)] group-hover:text-[var(--accent-primary)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
