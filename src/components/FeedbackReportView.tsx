"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Code2,
  Info,
  Lightbulb,
  Loader2,
  MessageSquareQuote,
  Sparkles,
  Target,
} from "lucide-react";
import { ProcessDisclaimerBanner } from "@/components/ProcessDisclaimerBanner";
import {
  getServerSessionsSnapshot,
  listSessions,
  subscribeSessions,
} from "@/lib/storage/sessions";
import { LEVEL_LABELS, ROUND_LABELS } from "@/lib/types/interview";

const emptySubscribe = () => () => {};

const SCORE_LABELS: Record<number, string> = {
  1: "Needs work",
  2: "Developing",
  3: "Solid",
  4: "Strong",
};

function scoreBadgeStyle(score: number): string {
  if (score >= 4) {
    return "bg-[var(--accent-soft)] text-[var(--accent-primary)] border-[var(--accent-border)]";
  }
  if (score === 3) {
    return "bg-[#edf7f0] text-[#166534] border-[#bbf7d0]";
  }
  if (score === 2) {
    return "bg-[var(--amber-bg)] text-[var(--amber-ink)] border-[var(--amber-border)]";
  }
  return "bg-[var(--danger-bg)] text-[var(--danger-ink)] border-[var(--danger-border)]";
}

interface FeedbackReportViewProps {
  sessionId: string;
}

export function FeedbackReportView({ sessionId }: FeedbackReportViewProps) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const allSessions = useSyncExternalStore(
    subscribeSessions,
    listSessions,
    getServerSessionsSnapshot
  );
  const session = allSessions.find((s) => s.id === sessionId) ?? null;

  if (!isClient) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[var(--ink-muted)]">
        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" aria-hidden="true" />
        Loading feedback report...
      </div>
    );
  }

  if (!session || !session.feedback) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16">
        <div className="ib-card p-8 text-center space-y-4">
          <h1 className="text-2xl font-bold text-[var(--ink-primary)]">
            Feedback report not found
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            Complete a mock interview session to view your rubric breakdown and
            personalized answer rewrite.
          </p>
          <Link
            href={session ? `/session/${session.id}/brief` : "/"}
            className="ib-btn-primary inline-flex"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {session ? "Back to Research Brief" : "Start new prep"}
          </Link>
        </div>
      </div>
    );
  }

  const { intake, feedback, transcript, codingState } = session;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-14 space-y-8">
      {/* Header */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <Link
            href={`/session/${session.id}/brief`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Back to Research Brief
          </Link>
          <Link
            href="/"
            className="text-sm font-medium text-[var(--accent-primary)] hover:underline"
          >
            Start another interview prep
          </Link>
        </div>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              {feedback.rubricType === "technical"
                ? "Technical Rubric Evaluation"
                : "Behavioral Rubric Evaluation"}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink-primary)] tracking-tight">
              {intake.company}: {intake.roleTitle}
            </h1>
            <p className="text-sm text-[var(--ink-secondary)]">
              {LEVEL_LABELS[intake.level]} · {ROUND_LABELS[intake.round]}
            </p>
          </div>

          <div
            id="feedback-overall-score"
            className={`ib-card px-5 py-3.5 flex items-center gap-3 self-start md:self-auto ${
              feedback.isSampleData
                ? "border-[var(--amber-border)] bg-[var(--amber-bg)]/60"
                : ""
            }`}
          >
            <Award
              className={`w-6 h-6 ${
                feedback.isSampleData
                  ? "text-[var(--amber-ink)]"
                  : "text-[var(--accent-primary)]"
              }`}
              aria-hidden="true"
            />
            <div>
              <p className="text-[11px] uppercase tracking-wider font-semibold text-[var(--ink-muted)]">
                {feedback.isSampleData ? "Sample Preview" : "Overall Estimate"}
              </p>
              {feedback.isSampleData ? (
                <p className="text-base font-bold text-[var(--amber-ink)] leading-tight">
                  SAMPLE, not graded
                </p>
              ) : (
                <p className="text-2xl font-bold font-mono text-[var(--ink-primary)] leading-tight">
                  {feedback.overallScore.toFixed(1)}
                  <span className="text-sm font-normal text-[var(--ink-muted)]">
                    {" "}
                    / 4.0
                  </span>
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Red Process Disclaimer Banner */}
      <ProcessDisclaimerBanner variant="feedback" />

      {/* Mandatory Disclaimer Banner */}
      <div
        id="feedback-disclaimer-banner"
        role="note"
        className="rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] px-4 py-3.5 text-sm text-[var(--amber-ink)] flex items-start gap-2.5"
      >
        <Info className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        <p className="font-medium">{feedback.disclaimer}</p>
      </div>

      {!session.brief && (
        <div
          id="research-skipped-notice"
          role="status"
          className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 py-3 text-xs sm:text-sm text-[var(--ink-secondary)]"
        >
          <strong className="font-semibold text-[var(--ink-primary)]">
            No company research was used in this session:
          </strong>{" "}
          Questions were general for this role and round (plus your intake
          details) because public research was skipped or unavailable.
        </div>
      )}

      {/* Summary + Optional Coding Telemetry */}
      <section className="ib-card p-6 space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
          Coaching Summary
        </h2>
        <p className="text-base text-[var(--ink-primary)] leading-relaxed">
          {feedback.summary}
        </p>

        {(feedback.hintsUsedCount !== undefined ||
          feedback.hiddenTestsTotal !== undefined) && (
          <div className="flex flex-wrap gap-3 pt-1">
            {feedback.hiddenTestsTotal !== undefined && (
              <span className="inline-flex items-center gap-1.5 text-xs font-mono bg-[var(--bg-subtle)] border border-[var(--border-hairline)] px-3 py-1 rounded-full text-[var(--ink-primary)]">
                <Code2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                Hidden tests passed: {feedback.hiddenTestsPassed ?? 0}/
                {feedback.hiddenTestsTotal}
              </span>
            )}
            {feedback.hintsUsedCount !== undefined && (
              <span className="inline-flex items-center gap-1.5 text-xs font-mono bg-[var(--bg-subtle)] border border-[var(--border-hairline)] px-3 py-1 rounded-full text-[var(--ink-primary)]">
                <Lightbulb className="w-3.5 h-3.5 text-[var(--amber-ink)]" aria-hidden="true" />
                Hints recorded: {feedback.hintsUsedCount}
              </span>
            )}
          </div>
        )}
      </section>

      {/* 6-Criterion Rubric Grid */}
      <section
        id="feedback-rubric-grid"
        aria-labelledby="rubric-breakdown-heading"
        className="space-y-4"
      >
        <h2
          id="rubric-breakdown-heading"
          className="text-lg font-semibold text-[var(--ink-primary)]"
        >
          {feedback.isSampleData
            ? "Rubric Breakdown (Sample Layout, Not Graded)"
            : "Rubric Breakdown (1–4 Scale)"}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {feedback.criteria.map((criterion) => (
            <article
              key={criterion.id}
              data-criterion-id={criterion.id}
              className="ib-card p-5 space-y-3.5 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-semibold text-[var(--ink-primary)]">
                    {criterion.name}
                  </h3>
                  {feedback.isSampleData ? (
                    <span className="inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full border shrink-0 bg-[var(--amber-bg)] text-[var(--amber-ink)] border-[var(--amber-border)]">
                      SAMPLE, not graded
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full border shrink-0 ${scoreBadgeStyle(criterion.score)}`}
                    >
                      <span className="font-mono">{criterion.score}/4</span>
                      <span>· {SCORE_LABELS[criterion.score] ?? ""}</span>
                    </span>
                  )}
                </div>

                {/* Visual 4-segment meter */}
                <div
                  className="grid grid-cols-4 gap-1.5"
                  aria-hidden="true"
                >
                  {[1, 2, 3, 4].map((step) => (
                    <span
                      key={step}
                      className={`h-1.5 rounded-full ${
                        feedback.isSampleData
                          ? "bg-[var(--amber-border)]/60"
                          : step <= criterion.score
                            ? "bg-[var(--accent-primary)]"
                            : "bg-[var(--bg-subtle)]"
                      }`}
                    />
                  ))}
                </div>

                <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
                  {criterion.rationale}
                </p>
              </div>

              <blockquote className="rounded-lg bg-[var(--bg-subtle)]/80 border-l-2 border-[var(--accent-primary)] px-3.5 py-2.5 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] flex items-center gap-1.5">
                  <MessageSquareQuote className="w-3.5 h-3.5" aria-hidden="true" />
                  Evidence from your session
                </p>
                <p className="text-xs text-[var(--ink-primary)] italic leading-relaxed">
                  &ldquo;{criterion.evidenceQuote}&rdquo;
                </p>
              </blockquote>
            </article>
          ))}
        </div>
      </section>

      {/* Top 3 Things to Improve */}
      <section
        id="feedback-top-improvements"
        aria-labelledby="top-improvements-heading"
        className="ib-card p-6 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Target className="w-5 h-5 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2
            id="top-improvements-heading"
            className="text-lg font-semibold text-[var(--ink-primary)]"
          >
            Top 3 Things to Improve
          </h2>
        </div>

        <ol className="space-y-3">
          {feedback.topImprovements.map((item, idx) => (
            <li
              key={`imp-${idx}`}
              className="flex items-start gap-3 text-sm text-[var(--ink-primary)] leading-relaxed"
            >
              <span className="w-6 h-6 rounded-full bg-[var(--accent-soft)] text-[var(--accent-primary)] border border-[var(--accent-border)] font-mono text-xs font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">
                {idx + 1}
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* Grounded Stronger Answer Rewrite */}
      <section
        id="feedback-stronger-rewrite"
        aria-labelledby="stronger-rewrite-heading"
        className="ib-card p-6 space-y-5"
      >
        <div className="space-y-1 border-b border-[var(--border-hairline)] pb-3">
          <div className="flex items-center gap-2 text-[var(--accent-primary)]">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <h2
              id="stronger-rewrite-heading"
              className="text-lg font-semibold text-[var(--ink-primary)]"
            >
              Stronger Version of a Weak Answer
            </h2>
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            Rebuilt strictly from details you actually shared, with no invented
            projects or metrics.
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
            Question
          </p>
          <p className="text-sm font-medium text-[var(--ink-primary)]">
            {feedback.strongerRewrite.questionPrompt}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-4 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
              Your original excerpt
            </p>
            <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
              &ldquo;{feedback.strongerRewrite.originalExcerpt}&rdquo;
            </p>
          </div>

          <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)]/50 p-4 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Stronger grounded version
            </p>
            <p className="text-sm text-[var(--ink-primary)] leading-relaxed whitespace-pre-line">
              {feedback.strongerRewrite.improvedAnswer}
            </p>
          </div>
        </div>

        <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
          <span className="font-semibold text-[var(--ink-primary)]">
            Why this lands better:{" "}
          </span>
          {feedback.strongerRewrite.whyStronger}
        </p>
      </section>

      {/* Collapsible Transcript & Code Review */}
      {((transcript && transcript.length > 0) || codingState?.code) && (
        <section className="ib-card p-6 space-y-3">
          <details>
            <summary className="text-sm font-semibold text-[var(--ink-primary)] cursor-pointer select-none">
              Review full session transcript
              {codingState?.code ? " & submitted code" : ""}
            </summary>

            <div className="mt-4 space-y-4">
              {codingState?.lastHiddenResults &&
                codingState.lastHiddenResults.length > 0 && (
                  <div id="feedback-hidden-tests" className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Hidden Test Results (
                      {
                        codingState.lastHiddenResults.filter((r) => r.passed)
                          .length
                      }
                      /{codingState.lastHiddenResults.length} passed)
                    </p>
                    <ul className="space-y-1.5">
                      {codingState.lastHiddenResults.map((res) => (
                        <li
                          key={res.testId}
                          className={`text-xs rounded-lg border px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 ${
                            res.passed
                              ? "bg-[#edf7f0] border-[#bbf7d0] text-[#166534]"
                              : "bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-ink)]"
                          }`}
                        >
                          <span className="font-medium">
                            {res.passed ? "PASS" : "FAIL"}: {res.description}
                          </span>
                          {!res.passed && (
                            <span className="font-mono text-[11px] opacity-90">
                              {res.error
                                ? res.error
                                : `got ${res.actual}, expected ${res.expected}`}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {codingState?.code && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Submitted Python Code ({codingState.problem.title})
                  </p>
                  <pre className="p-4 rounded-xl bg-[#18181b] text-[#f4f4f5] text-xs font-mono overflow-x-auto">
                    <code>{codingState.code}</code>
                  </pre>
                </div>
              )}

              {transcript && transcript.length > 0 && (
                <div className="space-y-3">
                  {transcript.map((entry) => (
                    <div
                      key={entry.id}
                      className="text-sm border-b last:border-b-0 border-[var(--border-hairline)] pb-3 last:pb-0"
                    >
                      <p className="text-xs font-semibold text-[var(--ink-muted)] mb-1">
                        {entry.role === "interviewer" ? "Interviewer" : "You"}
                      </p>
                      <p className="text-[var(--ink-primary)] whitespace-pre-line leading-relaxed">
                        {entry.text}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </details>
        </section>
      )}

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <Link
          href={`/session/${session.id}/brief`}
          className="ib-btn-secondary"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Review Brief &amp; Retry Practice
        </Link>
        <Link href="/" className="ib-btn-primary">
          Prepare for Another Interview
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
