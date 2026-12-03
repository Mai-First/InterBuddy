"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Code2,
  Loader2,
  MessageSquareText,
  Mic,
  RefreshCw,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { ErrorBanner } from "@/components/ErrorBanner";
import { updateSession } from "@/lib/storage/sessions";
import type {
  ApiErrorPayload,
  InterviewMode,
  InterviewSessionRecord,
  MockInterviewPlan,
} from "@/lib/types/interview";

interface MockInterviewPlanPanelProps {
  session: InterviewSessionRecord;
  voiceEnabled?: boolean;
  codingEnabled?: boolean;
}

export function MockInterviewPlanPanel({
  session,
  voiceEnabled = false,
  codingEnabled = false,
}: MockInterviewPlanPanelProps) {
  const router = useRouter();
  const isTechnicalRound = session.intake.round === "technical";

  const [isGenerating, setIsGenerating] = useState(false);
  const [apiError, setApiError] = useState<ApiErrorPayload | null>(null);
  const [selectedMode, setSelectedMode] = useState<InterviewMode>(
    session.selectedMode ?? "text"
  );
  const [showQuestions, setShowQuestions] = useState(false);

  async function handleGeneratePlan() {
    setApiError(null);
    setIsGenerating(true);

    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intake: session.intake,
          brief: session.brief,
        }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const payload: ApiErrorPayload =
          data && typeof data === "object" && "code" in data && "message" in data
            ? (data as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not generate the mock interview plan.",
              };
        setApiError(payload);
        setIsGenerating(false);
        return;
      }

      const plan = (data as { plan?: MockInterviewPlan })?.plan;
      if (!plan) {
        setApiError({
          code: "PARSE_ERROR",
          message: "Received an empty interview plan from the server.",
        });
        setIsGenerating(false);
        return;
      }

      updateSession(session.id, (prev) => ({
        ...prev,
        plan,
        transcript: undefined,
        feedback: undefined,
        completedAt: undefined,
      }));
    } catch {
      setApiError({
        code: "UPSTREAM_ERROR",
        message: "Network error while generating your mock interview plan.",
      });
    } finally {
      setIsGenerating(false);
    }
  }

  function handleStartSession() {
    const modeToUse: InterviewMode =
      selectedMode === "coding" && isTechnicalRound && codingEnabled
        ? "coding"
        : selectedMode === "voice" && voiceEnabled
          ? "voice"
          : "text";

    updateSession(session.id, (prev) => ({
      ...prev,
      selectedMode: modeToUse,
    }));

    if (modeToUse === "coding") {
      router.push(`/session/${session.id}/coding`);
    } else {
      router.push(`/session/${session.id}/interview?mode=${modeToUse}`);
    }
  }

  const plan = session.plan;

  return (
    <section
      id="mock-plan-panel"
      aria-labelledby="mock-plan-heading"
      className="ib-card p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[var(--accent-primary)]">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <h2
              id="mock-plan-heading"
              className="text-base sm:text-lg font-semibold text-[var(--ink-primary)]"
            >
              Mock Interview Plan
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-[var(--ink-secondary)]">
            {session.brief
              ? `Tailor 4 to 6 realistic questions and an interviewer persona from this brief${session.intake.resume ? " and your resume" : ""}.`
              : `Generate 4 to 6 general questions and an interviewer persona for this role and round${session.intake.resume ? " plus your resume" : ""} (no company research used).`}
          </p>
        </div>

        {plan && (
          <button
            id="plan-regenerate-button"
            type="button"
            onClick={() => void handleGeneratePlan()}
            disabled={isGenerating}
            className="ib-btn-secondary self-start sm:self-auto"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            Regenerate Plan
          </button>
        )}
      </div>

      {apiError && (
        <ErrorBanner
          error={apiError}
          onRetry={() => void handleGeneratePlan()}
          retryDisabled={isGenerating}
        />
      )}

      {!plan ? (
        <div className="space-y-4">
          <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
            Ready to practice? Generate your personalized interview plan first,
            then choose your practice mode.
            {isTechnicalRound
              ? " Because this is a Technical round, you can also jump straight into Live Coding Mode right now."
              : ""}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              id="generate-plan-button"
              type="button"
              onClick={() => void handleGeneratePlan()}
              disabled={isGenerating}
              className="ib-btn-primary"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Designing interview plan...
                </>
              ) : (
                <>
                  Generate Mock Interview Plan
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>

            {isTechnicalRound && codingEnabled && (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  id="quick-start-coding-button"
                  type="button"
                  onClick={() => {
                    updateSession(session.id, (prev) => ({
                      ...prev,
                      selectedMode: "coding",
                    }));
                    router.push(`/session/${session.id}/coding`);
                  }}
                  className="ib-btn-secondary"
                >
                  <Code2 className="w-4 h-4" aria-hidden="true" />
                  Jump to Coding Mode
                </button>
                <span
                  id="coding-mode-headsup"
                  className="text-xs text-[var(--ink-secondary)]"
                >
                  Heads up: this can take a few minutes.
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Interviewer Persona */}
          <div
            id="plan-persona-card"
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 p-4 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-primary)] inline-flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-[var(--ink-primary)]">
                    {plan.persona.name}
                  </p>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    {plan.persona.roleTitle}
                  </p>
                </div>
              </div>
              <span className="text-xs font-medium bg-white border border-[var(--border-hairline)] text-[var(--ink-secondary)] px-2.5 py-1 rounded-full">
                {plan.persona.tone}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs text-[var(--ink-secondary)]">
              <p>
                <span className="font-semibold text-[var(--ink-primary)]">
                  Pacing:{" "}
                </span>
                {plan.persona.pacing}
              </p>
              <p>
                <span className="font-semibold text-[var(--ink-primary)]">
                  Probing style:{" "}
                </span>
                {plan.persona.probingStyle}
              </p>
            </div>
          </div>

          {/* Question overview (categories + optional spoiler toggle) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[var(--ink-primary)]">
                {plan.questions.length} tailored questions prepared
              </p>
              <button
                id="toggle-question-preview"
                type="button"
                onClick={() => setShowQuestions((prev) => !prev)}
                className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                {showQuestions ? "Hide prompts" : "Preview prompts"}
              </button>
            </div>

            <ol className="space-y-2">
              {plan.questions.map((q, idx) => (
                <li
                  key={q.id}
                  className="rounded-lg border border-[var(--border-hairline)] bg-white px-3.5 py-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      Q{idx + 1}. {q.category}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                      ~{Math.round(q.targetSeconds / 60)} min
                    </span>
                  </div>
                  <p className="text-[var(--ink-secondary)]">
                    {showQuestions ? q.prompt : q.intent}
                  </p>
                </li>
              ))}
            </ol>
          </div>

          {/* Mode Selection */}
          <fieldset className="space-y-2.5">
            <legend className="text-sm font-semibold text-[var(--ink-primary)]">
              Choose practice mode
            </legend>
            <div
              className={`grid grid-cols-1 ${
                isTechnicalRound ? "sm:grid-cols-3" : "sm:grid-cols-2"
              } gap-3`}
            >
              {/* Text mode */}
              <label
                htmlFor="mode-option-text"
                className={`p-3.5 rounded-xl border cursor-pointer transition-all space-y-1 ${
                  selectedMode === "text"
                    ? "border-[var(--accent-primary)] bg-[var(--accent-soft)]"
                    : "border-[var(--border-strong)] bg-white hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <input
                  id="mode-option-text"
                  type="radio"
                  name="practice-mode"
                  value="text"
                  checked={selectedMode === "text"}
                  onChange={() => setSelectedMode("text")}
                  className="sr-only"
                />
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
                  <MessageSquareText
                    className="w-4 h-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  Text Interview
                </div>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Type answers with live follow-ups, timer, and full rubric scoring.
                </p>
              </label>

              {/* Voice mode */}
              <label
                htmlFor="mode-option-voice"
                className={`p-3.5 rounded-xl border transition-all space-y-1 ${
                  !voiceEnabled
                    ? "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 opacity-70 cursor-not-allowed"
                    : selectedMode === "voice"
                      ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] cursor-pointer"
                      : "border-[var(--border-strong)] bg-white hover:bg-[var(--bg-subtle)] cursor-pointer"
                }`}
              >
                <input
                  id="mode-option-voice"
                  type="radio"
                  name="practice-mode"
                  value="voice"
                  disabled={!voiceEnabled}
                  checked={selectedMode === "voice"}
                  onChange={() => setSelectedMode("voice")}
                  className="sr-only"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
                    <Mic
                      className="w-4 h-4 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    Voice Mode
                  </span>
                  {!voiceEnabled && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white border border-[var(--border-hairline)] text-[var(--ink-muted)]">
                      Phase 3
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Spoken questions with live captions, mic listening, and text fallback.
                </p>
              </label>

              {/* Coding mode (ONLY offered for technical rounds) */}
              {isTechnicalRound && (
                <label
                  htmlFor="mode-option-coding"
                  className={`p-3.5 rounded-xl border transition-all space-y-1 ${
                    !codingEnabled
                      ? "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 opacity-70 cursor-not-allowed"
                      : selectedMode === "coding"
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] cursor-pointer"
                        : "border-[var(--border-strong)] bg-white hover:bg-[var(--bg-subtle)] cursor-pointer"
                  }`}
                >
                  <input
                    id="mode-option-coding"
                    type="radio"
                    name="practice-mode"
                    value="coding"
                    disabled={!codingEnabled}
                    checked={selectedMode === "coding"}
                    onChange={() => setSelectedMode("coding")}
                    className="sr-only"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
                      <Code2
                        className="w-4 h-4 text-[var(--accent-primary)]"
                        aria-hidden="true"
                      />
                      Coding Mode
                    </span>
                    {!codingEnabled && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white border border-[var(--border-hairline)] text-[var(--ink-muted)]">
                        Phase 4
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    Python in-browser editor (Pyodide), hidden tests, hints &amp; live probing. Heads up: generating a verified problem can take a few minutes.
                  </p>
                </label>
              )}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {session.feedback && (
              <button
                id="view-previous-feedback-button"
                type="button"
                onClick={() => router.push(`/session/${session.id}/feedback`)}
                className="ib-btn-secondary"
              >
                {session.feedback.isSampleData
                  ? "View Last Sample Feedback (Not Graded)"
                  : `View Last Feedback (${session.feedback.overallScore.toFixed(1)}/4)`}
              </button>
            )}
            <button
              id="start-mock-interview-button"
              type="button"
              onClick={handleStartSession}
              className="ib-btn-primary ml-auto"
            >
              Start Mock Interview
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
