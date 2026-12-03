"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  Circle,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { ErrorBanner } from "@/components/ErrorBanner";
import {
  EstimatedProgressCard,
  type ProgressStep,
} from "@/components/EstimatedProgressCard";
import { MockInterviewPlanPanel } from "@/components/MockInterviewPlanPanel";
import { ProcessDisclaimerBanner } from "@/components/ProcessDisclaimerBanner";
import { useSampleMode } from "@/lib/sample/use-sample-mode";
import {
  getServerSessionsSnapshot,
  listSessions,
  subscribeSessions,
  toggleChecklistItem,
  updateSession,
} from "@/lib/storage/sessions";
import {
  LEVEL_LABELS,
  ROUND_LABELS,
  type ApiErrorPayload,
  type CitedClaim,
  type GroundedSource,
  type ResearchBrief,
  type SourceCoverage,
} from "@/lib/types/interview";

interface ResearchBriefViewProps {
  sessionId: string;
}

function getDaysUntil(dateStr: string): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return dateStr;
  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays > 1) return `In ${diffDays} days`;
  return `${Math.abs(diffDays)} days ago`;
}

function SourceTypeBadge({ type }: { type: GroundedSource["sourceType"] }) {
  const isOfficial = type === "official source";
  return (
    <span className={isOfficial ? "ib-badge-official" : "ib-badge-candidate"}>
      {isOfficial ? (
        <Building2 className="w-3 h-3" aria-hidden="true" />
      ) : (
        <Users className="w-3 h-3" aria-hidden="true" />
      )}
      {type}
    </span>
  );
}

function CoverageBanner({
  coverage,
  note,
  sourceCount,
}: {
  coverage: SourceCoverage;
  note: string;
  sourceCount: number;
}) {
  const isStrong = coverage === "strong";
  const isNone = coverage === "none";

  const heading =
    coverage === "strong"
      ? `Strong public source coverage (${sourceCount} verified sources)`
      : coverage === "conflicting"
        ? `Conflicting public reports (${sourceCount} verified sources)`
        : coverage === "limited"
          ? `Limited public sources found (${sourceCount} verified ${sourceCount === 1 ? "source" : "sources"})`
          : "No verifiable public sources found";

  return (
    <div
      id="brief-coverage-banner"
      role="status"
      className={`rounded-xl border p-4 sm:p-5 flex items-start gap-3 ${
        isStrong
          ? "bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-primary)]"
          : isNone
            ? "bg-[var(--bg-subtle)] border-[var(--border-strong)] text-[var(--ink-primary)]"
            : "bg-[var(--amber-bg)] border-[var(--amber-border)] text-[var(--amber-ink)]"
      }`}
    >
      {isStrong ? (
        <ShieldCheck className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
      ) : isNone ? (
        <Info className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
      ) : (
        <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
      )}
      <div className="space-y-1 min-w-0">
        <p className="text-sm font-semibold">{heading}</p>
        <p className="text-sm leading-relaxed opacity-95">{note}</p>
      </div>
    </div>
  );
}

function ClaimSection({
  id,
  title,
  claims,
  sourceMap,
  emptyLabel,
}: {
  id: string;
  title: string;
  claims: CitedClaim[];
  sourceMap: Map<number, GroundedSource>;
  emptyLabel: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="ib-card p-6 space-y-4"
    >
      <h2
        id={`${id}-heading`}
        className="text-base sm:text-lg font-semibold text-[var(--ink-primary)] border-b border-[var(--border-hairline)] pb-3"
      >
        {title}
      </h2>

      {claims.length === 0 ? (
        <p className="text-sm text-[var(--ink-muted)] italic">{emptyLabel}</p>
      ) : (
        <ul className="space-y-4">
          {claims.map((item, idx) => {
            const citedSources = item.sourceIds
              .map((sid) => sourceMap.get(sid))
              .filter((s): s is GroundedSource => Boolean(s));

            return (
              <li
                key={`${id}-claim-${idx}`}
                className="space-y-2 pb-4 last:pb-0 border-b last:border-b-0 border-[var(--border-hairline)]/70"
              >
                <p className="text-sm sm:text-[0.95rem] text-[var(--ink-primary)] leading-relaxed">
                  {item.claim}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <SourceTypeBadge type={item.sourceType} />
                  {citedSources.map((src) => (
                    <a
                      key={`${id}-${idx}-src-${src.id}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--accent-primary)] bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] px-2 py-0.5 rounded-md border border-[var(--border-hairline)] transition-colors max-w-[260px]"
                      title={`${src.title} (${src.sourceType})`}
                    >
                      <span className="font-mono text-[11px] font-semibold">
                        [{src.id + 1}]
                      </span>
                      <span className="truncate">{src.domain}</span>
                      <ExternalLink
                        className="w-3 h-3 shrink-0 opacity-70"
                        aria-hidden="true"
                      />
                    </a>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const emptySubscribe = () => () => {};

export function ResearchBriefView({ sessionId }: ResearchBriefViewProps) {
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

  const sampleMode = useSampleMode();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [apiError, setApiError] = useState<ApiErrorPayload | null>(null);

  async function handleRefreshResearch() {
    if (!session) return;
    setApiError(null);
    setIsRefreshing(true);

    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(session.intake),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        const payload: ApiErrorPayload =
          data && typeof data === "object" && "code" in data && "message" in data
            ? (data as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not refresh the research brief. Please try again.",
              };
        setApiError(payload);
        setIsRefreshing(false);
        return;
      }

      const brief = (data as { brief?: ResearchBrief })?.brief;
      if (brief) {
        updateSession(session.id, (prev) => ({
          ...prev,
          brief,
          researchSkipped: false,
          researchSkippedReason: undefined,
          checkedChecklistIds: [],
        }));
      }
    } catch {
      setApiError({
        code: "UPSTREAM_ERROR",
        message: "Network error while refreshing the research brief.",
      });
    } finally {
      setIsRefreshing(false);
    }
  }

  function handleChecklistToggle(itemId: string) {
    if (!session) return;
    toggleChecklistItem(session.id, itemId);
  }

  if (!isClient) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[var(--ink-muted)]">
        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" aria-hidden="true" />
        Loading interview session...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16">
        <div className="ib-card p-8 text-center space-y-4">
          <h1 className="text-2xl font-bold text-[var(--ink-primary)]">
            Interview session not found
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            This session isn&apos;t stored in this browser&apos;s local storage.
            Start a fresh intake to begin.
          </p>
          <Link href="/" className="ib-btn-primary inline-flex">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Back to intake
          </Link>
        </div>
      </div>
    );
  }

  const researchRefreshSteps: ProgressStep[] = [
    { label: "Searching sources", afterSeconds: 0 },
    { label: "Reading candidate reports", afterSeconds: 20 },
    { label: "Verifying citations", afterSeconds: 50 },
    { label: "Writing your brief", afterSeconds: 80 },
  ];

  if (!session.brief) {
    const { intake } = session;
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-12 space-y-8">
        <div className="space-y-4">
          <Link
            href="/"
            id="brief-back-intake"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            New interview setup
          </Link>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Direct Practice Mode (No Company Research)
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink-primary)] tracking-tight">
                {intake.company}: {intake.roleTitle}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--ink-secondary)]">
                <span>{LEVEL_LABELS[intake.level]}</span>
                <span aria-hidden="true">&middot;</span>
                <span>{ROUND_LABELS[intake.round]}</span>
                <span aria-hidden="true">&middot;</span>
                <span className="inline-flex items-center gap-1.5 font-mono text-xs bg-[var(--bg-subtle)] px-2.5 py-0.5 rounded-full border border-[var(--border-hairline)]">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  {intake.interviewDate} ({getDaysUntil(intake.interviewDate)})
                </span>
              </div>
            </div>

            <button
              id="brief-refresh-button"
              type="button"
              onClick={() => void handleRefreshResearch()}
              disabled={isRefreshing}
              className="ib-btn-secondary shrink-0 self-start md:self-auto"
            >
              {isRefreshing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  {sampleMode ? "Loading sample data..." : "Searching..."}
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  Try Research Brief
                </>
              )}
            </button>
          </div>
        </div>

        <ProcessDisclaimerBanner variant="skip" />

        {isRefreshing && !sampleMode && (
          <EstimatedProgressCard
            id="brief-research-progress"
            title={`Researching ${intake.company} ${intake.roleTitle} interviews...`}
            subtitle="Searching public prep pages and candidate reports via Google Search grounding."
            estimateNote="Usually takes a few minutes (about 1.5 to 2 minutes)."
            steps={researchRefreshSteps}
          />
        )}

        {apiError && (
          <ErrorBanner
            error={apiError}
            onRetry={() => void handleRefreshResearch()}
            retryDisabled={isRefreshing}
          />
        )}

        <div
          id="research-skipped-notice"
          role="status"
          className="rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] p-4 sm:p-5 text-[var(--amber-ink)] flex items-start gap-3"
        >
          <Info className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-semibold">
              No company research available for this session
            </p>
            <p className="text-sm leading-relaxed">
              {session.researchSkippedReason ||
                "Public company research was skipped."}{" "}
              No ungrounded brief or company-specific claims were generated. Your
              mock interview questions below will be general for a{" "}
              {LEVEL_LABELS[intake.level]} {intake.roleTitle}{" "}
              {ROUND_LABELS[intake.round]} round, tailored to any job
              description, resume, focus areas, or concerns you entered.
            </p>
          </div>
        </div>

        <MockInterviewPlanPanel session={session} voiceEnabled codingEnabled />
      </div>
    );
  }

  const { intake, brief, checkedChecklistIds } = session;
  const sourceMap = new Map<number, GroundedSource>(
    brief.sources.map((s) => [s.id, s])
  );
  const completedCount = brief.prepChecklist.filter((item) =>
    checkedChecklistIds.includes(item.id)
  ).length;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-12 space-y-8">
      {/* Header */}
      <div className="space-y-4">
        <Link
          href="/"
          id="brief-back-intake"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          New interview setup
        </Link>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Grounded Interview Brief
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink-primary)] tracking-tight">
              {intake.company}: {intake.roleTitle}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--ink-secondary)]">
              <span>{LEVEL_LABELS[intake.level]}</span>
              <span aria-hidden="true">&middot;</span>
              <span>{ROUND_LABELS[intake.round]}</span>
              <span aria-hidden="true">&middot;</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs bg-[var(--bg-subtle)] px-2.5 py-0.5 rounded-full border border-[var(--border-hairline)]">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                {intake.interviewDate} ({getDaysUntil(intake.interviewDate)})
              </span>
            </div>
          </div>

          <button
            id="brief-refresh-button"
            type="button"
            onClick={() => void handleRefreshResearch()}
            disabled={isRefreshing}
            className="ib-btn-secondary shrink-0 self-start md:self-auto"
          >
            {isRefreshing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                {sampleMode ? "Loading sample data..." : "Re-searching..."}
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                {sampleMode ? "Reload Sample Brief" : "Re-run Research"}
              </>
            )}
          </button>
        </div>
      </div>

      <ProcessDisclaimerBanner variant="brief" />

      {isRefreshing && !sampleMode && (
        <EstimatedProgressCard
          id="brief-research-progress"
          title={`Refreshing research for ${intake.company} ${intake.roleTitle}...`}
          subtitle="Searching public prep pages and candidate reports via Google Search grounding."
          estimateNote="Usually takes a few minutes (about 1.5 to 2 minutes)."
          steps={researchRefreshSteps}
        />
      )}

      {apiError && (
        <ErrorBanner
          error={apiError}
          onRetry={() => void handleRefreshResearch()}
          retryDisabled={isRefreshing}
        />
      )}

      {/* Coverage / Honesty Banner */}
      <CoverageBanner
        coverage={brief.sourceCoverage}
        note={brief.coverageNote}
        sourceCount={brief.sources.length}
      />

      {/* Executive Summary */}
      {brief.summary && (
        <section
          id="brief-summary"
          aria-labelledby="brief-summary-heading"
          className="ib-card p-6 space-y-2"
        >
          <h2
            id="brief-summary-heading"
            className="text-sm font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
          >
            Overview
          </h2>
          <p className="text-base text-[var(--ink-primary)] leading-relaxed">
            {brief.summary}
          </p>
        </section>
      )}

      {/* Main 2-column content layout: 4 cited intelligence cards + Prep Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          <ClaimSection
            id="brief-format"
            title="Typical Format & Length"
            claims={brief.formatAndLength}
            sourceMap={sourceMap}
            emptyLabel="No verifiable public sources reported the exact format or length for this round."
          />

          <ClaimSection
            id="brief-questions"
            title="Common Question Types"
            claims={brief.commonQuestionTypes}
            sourceMap={sourceMap}
            emptyLabel="No verifiable public sources detailed specific question categories for this round."
          />

          <ClaimSection
            id="brief-values"
            title="What Interviewers Reportedly Value"
            claims={brief.whatInterviewersValue}
            sourceMap={sourceMap}
            emptyLabel="No verifiable public sources detailed evaluation criteria for this company and round."
          />

          <ClaimSection
            id="brief-mistakes"
            title="Common Mistakes to Avoid"
            claims={brief.commonMistakes}
            sourceMap={sourceMap}
            emptyLabel="No verifiable public sources specifically documented common mistakes for this round."
          />
        </div>

        {/* Sticky Sidebar: Tailored Prep Checklist + Phase 2 Handoff */}
        <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-24">
          <section
            id="brief-checklist"
            aria-labelledby="brief-checklist-heading"
            className="ib-card p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
              <h2
                id="brief-checklist-heading"
                className="text-base font-semibold text-[var(--ink-primary)]"
              >
                Tailored Prep Checklist
              </h2>
              <span className="text-xs font-mono text-[var(--ink-muted)]">
                {completedCount}/{brief.prepChecklist.length}
              </span>
            </div>

            {brief.prepChecklist.length === 0 ? (
              <p className="text-sm text-[var(--ink-muted)]">
                No checklist items were generated.
              </p>
            ) : (
              <ul className="space-y-3">
                {brief.prepChecklist.map((item) => {
                  const checked = checkedChecklistIds.includes(item.id);
                  const linkedSources = item.sourceIds
                    .map((sid) => sourceMap.get(sid))
                    .filter((s): s is GroundedSource => Boolean(s));

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        id={`checklist-toggle-${item.id}`}
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => handleChecklistToggle(item.id)}
                        className={`w-full text-left p-3 rounded-xl border transition-colors flex items-start gap-2.5 cursor-pointer ${
                          checked
                            ? "bg-[var(--bg-subtle)]/70 border-[var(--border-hairline)]"
                            : "bg-white border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/40"
                        }`}
                      >
                        {checked ? (
                          <CheckCircle2
                            className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        ) : (
                          <Circle
                            className="w-4 h-4 text-[var(--ink-muted)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        )}
                        <div className="space-y-1 min-w-0">
                          <p
                            className={`text-sm font-medium leading-snug ${
                              checked
                                ? "line-through text-[var(--ink-muted)]"
                                : "text-[var(--ink-primary)]"
                            }`}
                          >
                            {item.task}
                          </p>
                          <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                            {item.rationale}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {item.tailoredFromIntake && linkedSources.length === 0 && (
                              <span className="text-[11px] font-medium text-[var(--ink-muted)] bg-[var(--bg-subtle)] px-2 py-0.5 rounded-full">
                                Tailored from your intake
                              </span>
                            )}
                            {linkedSources.map((src) => (
                              <span
                                key={`${item.id}-src-${src.id}`}
                                className="text-[11px] font-mono text-[var(--accent-primary)] bg-[var(--accent-soft)] px-1.5 py-0.5 rounded"
                              >
                                [{src.id + 1}] {src.domain}
                              </span>
                            ))}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>

      {/* Mock Interview Plan & Practice Mode Selection */}
      <MockInterviewPlanPanel session={session} voiceEnabled codingEnabled />

      {/* Verified Sources Ledger */}
      <section
        id="brief-sources"
        aria-labelledby="brief-sources-heading"
        className="ib-card p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2
              id="brief-sources-heading"
              className="text-base font-semibold text-[var(--ink-primary)]"
            >
              Verified Public Sources ({brief.sources.length})
            </h2>
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            Retrieved via Google Search grounding, never scraped directly.
          </p>
        </div>

        {brief.sources.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)]">
            No public web sources were returned for this query.
          </p>
        ) : (
          <ol className="space-y-3">
            {brief.sources.map((src) => (
              <li
                key={`ledger-src-${src.id}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2 border-b last:border-b-0 border-[var(--border-hairline)]/60"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="font-mono text-xs font-semibold text-[var(--ink-muted)] mt-0.5 shrink-0">
                    [{src.id + 1}]
                  </span>
                  <div className="min-w-0">
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-medium text-[var(--ink-primary)] hover:text-[var(--accent-primary)] inline-flex items-center gap-1.5 break-words"
                    >
                      <span>{src.title}</span>
                      <ExternalLink
                        className="w-3.5 h-3.5 shrink-0 opacity-65"
                        aria-hidden="true"
                      />
                    </a>
                    <p className="text-xs text-[var(--ink-muted)] font-mono truncate">
                      {src.domain}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 pl-7 sm:pl-0">
                  <SourceTypeBadge type={src.sourceType} />
                </div>
              </li>
            ))}
          </ol>
        )}

        {brief.searchQueries.length > 0 && (
          <details className="pt-2">
            <summary className="text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer select-none">
              View Google Search queries used ({brief.searchQueries.length})
            </summary>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {brief.searchQueries.map((query, i) => (
                <span
                  key={`sq-${i}`}
                  className="text-xs font-mono bg-[var(--bg-subtle)] text-[var(--ink-secondary)] px-2.5 py-1 rounded-md border border-[var(--border-hairline)]"
                >
                  {query}
                </span>
              ))}
            </div>
          </details>
        )}
      </section>
    </div>
  );
}
