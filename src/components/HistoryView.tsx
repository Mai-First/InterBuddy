"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Clock,
  Code2,
  Download,
  FileText,
  History,
  Loader2,
  MessageSquareText,
  Mic,
  Trash2,
  TrendingUp,
} from "lucide-react";
import {
  clearAllSessions,
  deleteSession,
  exportSessionsJson,
  getServerSessionsSnapshot,
  listSessions,
  subscribeSessions,
} from "@/lib/storage/sessions";
import {
  INTERVIEW_ROUNDS,
  LEVEL_LABELS,
  MODE_LABELS,
  ROUND_LABELS,
  type InterviewRound,
  type InterviewSessionRecord,
} from "@/lib/types/interview";

const emptySubscribe = () => () => {};

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function getPracticeHref(session: InterviewSessionRecord): string {
  if (
    session.selectedMode === "coding" &&
    session.intake.round === "technical"
  ) {
    return `/session/${session.id}/coding`;
  }
  const mode = session.selectedMode === "voice" ? "voice" : "text";
  return `/session/${session.id}/interview?mode=${mode}`;
}

interface CriterionAggregate {
  id: string;
  name: string;
  rubricType: "behavioral" | "technical";
  average: number;
  latest: number;
  first: number;
  count: number;
}

function computeCriterionAggregates(
  gradedChronological: InterviewSessionRecord[]
): CriterionAggregate[] {
  const map = new Map<
    string,
    {
      id: string;
      name: string;
      rubricType: "behavioral" | "technical";
      scores: number[];
    }
  >();

  for (const session of gradedChronological) {
    const fb = session.feedback;
    if (!fb || fb.isSampleData) continue;
    for (const c of fb.criteria) {
      const key = `${fb.rubricType}:${c.id}`;
      const existing = map.get(key);
      if (existing) {
        existing.scores.push(c.score);
      } else {
        map.set(key, {
          id: c.id,
          name: c.name,
          rubricType: fb.rubricType,
          scores: [c.score],
        });
      }
    }
  }

  return Array.from(map.values()).map((entry) => {
    const sum = entry.scores.reduce((acc, s) => acc + s, 0);
    return {
      id: entry.id,
      name: entry.name,
      rubricType: entry.rubricType,
      average: Math.round((sum / entry.scores.length) * 10) / 10,
      latest: entry.scores[entry.scores.length - 1],
      first: entry.scores[0],
      count: entry.scores.length,
    };
  });
}

function OverallScoreTrendChart({
  gradedChronological,
}: {
  gradedChronological: InterviewSessionRecord[];
}) {
  const width = 640;
  const height = 210;
  const padLeft = 42;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yForScore = (score: number) =>
    padTop + plotH - ((Math.max(1, Math.min(4, score)) - 1) / 3) * plotH;

  const points = gradedChronological.map((session, idx) => {
    const x =
      gradedChronological.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (gradedChronological.length - 1)) * plotW;
    const score = session.feedback!.overallScore;
    return {
      x,
      y: yForScore(score),
      score,
      company: session.intake.company,
      round: ROUND_LABELS[session.intake.round],
      dateLabel: formatShortDate(session.completedAt || session.updatedAt),
      id: session.id,
    };
  });

  const polylinePoints = points.map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <div className="w-full overflow-x-auto">
      <svg
        id="history-progress-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Overall rubric score trend across ${points.length} graded ${points.length === 1 ? "session" : "sessions"}`}
        className="w-full min-w-[300px] h-auto"
      >
        {/* Horizontal score grid lines (1.0 to 4.0) */}
        {[1, 2, 3, 4].map((tick) => {
          const y = yForScore(tick);
          return (
            <g key={`grid-${tick}`}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e5e2dc"
                strokeDasharray={tick === 1 ? undefined : "4 4"}
                strokeWidth="1"
              />
              <text
                x={padLeft - 10}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="#5c5c66"
                fontFamily="var(--font-jetbrains-mono), monospace"
              >
                {tick}.0
              </text>
            </g>
          );
        })}

        {/* Trend line */}
        {points.length >= 2 && (
          <polyline
            fill="none"
            stroke="#0f5c52"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}

        {/* Data points & labels */}
        {points.map((pt, idx) => (
          <g key={pt.id}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r="5.5"
              fill="#ffffff"
              stroke="#0f5c52"
              strokeWidth="2.5"
            >
              <title>
                {pt.company} ({pt.round}) on {pt.dateLabel}:{" "}
                {pt.score.toFixed(1)}/4.0
              </title>
            </circle>
            <text
              x={pt.x}
              y={pt.y - 10}
              textAnchor="middle"
              fontSize="11"
              fontWeight="600"
              fill="#0f5c52"
              fontFamily="var(--font-jetbrains-mono), monospace"
            >
              {pt.score.toFixed(1)}
            </text>
            {(points.length <= 7 ||
              idx === 0 ||
              idx === points.length - 1 ||
              idx % Math.ceil(points.length / 6) === 0) && (
              <text
                x={pt.x}
                y={height - 12}
                textAnchor="middle"
                fontSize="10.5"
                fill="#5c5c66"
              >
                {pt.dateLabel}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

export function HistoryView() {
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

  const [roundFilter, setRoundFilter] = useState<InterviewRound | "all">("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  if (!isClient) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[var(--ink-muted)]">
        <Loader2
          className="w-5 h-5 animate-spin mx-auto mb-2"
          aria-hidden="true"
        />
        Loading your saved sessions...
      </div>
    );
  }

  const filteredSessions =
    roundFilter === "all"
      ? allSessions
      : allSessions.filter((s) => s.intake.round === roundFilter);

  // Only real graded sessions (exclude ungraded Sample Mode previews) count toward score progress
  const gradedChronological = [...filteredSessions]
    .filter((s) => Boolean(s.feedback && !s.feedback.isSampleData))
    .sort((a, b) =>
      (a.completedAt || a.updatedAt).localeCompare(b.completedAt || b.updatedAt)
    );

  const overallAverage =
    gradedChronological.length > 0
      ? Math.round(
          (gradedChronological.reduce(
            (sum, s) => sum + (s.feedback?.overallScore ?? 0),
            0
          ) /
            gradedChronological.length) *
            10
        ) / 10
      : null;

  const latestGraded =
    gradedChronological.length > 0
      ? gradedChronological[gradedChronological.length - 1]
      : null;

  const criterionAggregates = computeCriterionAggregates(gradedChronological);
  const behavioralAggs = criterionAggregates.filter(
    (c) => c.rubricType === "behavioral"
  );
  const technicalAggs = criterionAggregates.filter(
    (c) => c.rubricType === "technical"
  );

  function handleExportJson() {
    const json = exportSessionsJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `interbuddy-history-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12 pb-14 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            Local Browser History
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--ink-primary)] tracking-tight">
            Sessions &amp; Progress Over Time
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            Saved strictly in this browser&apos;s localStorage. Review past
            briefs, transcripts, code, hints, and rubric trends.
          </p>
        </div>

        {allSessions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              id="history-export-button"
              type="button"
              onClick={handleExportJson}
              className="ib-btn-secondary !py-2 !px-3 text-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export JSON
            </button>
            <button
              id="history-clear-all-button"
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-[var(--danger-border)] bg-white text-[var(--danger-ink)] hover:bg-[var(--danger-bg)] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Clear All
            </button>
          </div>
        )}
      </div>

      {/* Clear All Confirmation Panel */}
      {confirmClearAll && (
        <div
          id="history-clear-all-confirm"
          role="alertdialog"
          aria-labelledby="clear-all-heading"
          className="rounded-xl border-2 border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 sm:p-5 text-[var(--danger-ink)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="w-5 h-5 mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <h2 id="clear-all-heading" className="text-sm font-semibold">
                Delete all {allSessions.length} saved sessions?
              </h2>
              <p className="text-xs sm:text-sm opacity-95">
                This permanently clears all local briefs, interview transcripts,
                saved Python code, and rubric scores from this browser.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              id="history-clear-all-cancel"
              type="button"
              onClick={() => setConfirmClearAll(false)}
              className="ib-btn-secondary !py-1.5 !px-3 text-xs"
            >
              Cancel
            </button>
            <button
              id="history-clear-all-confirm-btn"
              type="button"
              onClick={() => {
                clearAllSessions();
                setConfirmClearAll(false);
                setConfirmDeleteId(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-lg bg-[#be123c] text-white hover:bg-[#9f1239] transition-colors cursor-pointer"
            >
              Yes, clear all
            </button>
          </div>
        </div>
      )}

      {/* Empty State (zero sessions saved anywhere) */}
      {allSessions.length === 0 ? (
        <section
          id="history-empty-state"
          className="ib-card p-10 text-center space-y-4"
        >
          <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-primary)] inline-flex items-center justify-center mx-auto">
            <History className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-bold text-[var(--ink-primary)]">
              No saved sessions yet
            </h2>
            <p className="text-sm text-[var(--ink-secondary)]">
              Complete a research brief or practice mock interview and it will
              appear here automatically so you can track your rubric scores over
              time.
            </p>
          </div>
          <Link href="/" className="ib-btn-primary inline-flex">
            Start your first interview prep
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </section>
      ) : (
        <>
          {/* Round Filter Pills */}
          <div
            role="group"
            aria-label="Filter sessions by interview round"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              id="history-filter-all"
              type="button"
              aria-pressed={roundFilter === "all"}
              onClick={() => setRoundFilter("all")}
              className={`text-xs font-medium px-3 py-1.5 rounded-full border transition-colors cursor-pointer ${
                roundFilter === "all"
                  ? "bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]"
                  : "bg-white text-[var(--ink-secondary)] border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              All rounds ({allSessions.length})
            </button>
            {INTERVIEW_ROUNDS.map((rnd) => {
              const count = allSessions.filter(
                (s) => s.intake.round === rnd
              ).length;
              return (
                <button
                  key={rnd}
                  id={`history-filter-${rnd}`}
                  type="button"
                  aria-pressed={roundFilter === rnd}
                  onClick={() => setRoundFilter(rnd)}
                  className={`text-xs font-medium px-3 py-1.5 rounded-full border transition-colors cursor-pointer ${
                    roundFilter === rnd
                      ? "bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]"
                      : "bg-white text-[var(--ink-secondary)] border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {ROUND_LABELS[rnd]} ({count})
                </button>
              );
            })}
          </div>

          {/* Summary Stats Strip */}
          <section
            aria-label="Progress summary"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3.5"
          >
            <div className="ib-card p-4 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Saved Sessions
              </p>
              <p
                id="history-stat-total"
                className="text-2xl font-bold font-mono text-[var(--ink-primary)]"
              >
                {filteredSessions.length}
              </p>
            </div>
            <div className="ib-card p-4 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Graded Sessions
              </p>
              <p
                id="history-stat-graded"
                className="text-2xl font-bold font-mono text-[var(--ink-primary)]"
              >
                {gradedChronological.length}
              </p>
            </div>
            <div className="ib-card p-4 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Average Overall
              </p>
              <p
                id="history-stat-avg"
                className="text-2xl font-bold font-mono text-[var(--accent-primary)]"
              >
                {overallAverage !== null ? `${overallAverage.toFixed(1)}/4` : "N/A"}
              </p>
            </div>
            <div className="ib-card p-4 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Latest Score
              </p>
              <p
                id="history-stat-latest"
                className="text-2xl font-bold font-mono text-[var(--ink-primary)]"
              >
                {latestGraded?.feedback
                  ? `${latestGraded.feedback.overallScore.toFixed(1)}/4`
                  : "N/A"}
              </p>
            </div>
          </section>

          {/* Progress Over Time Chart + Per-Criterion Breakdown */}
          {gradedChronological.length > 0 && (
            <section
              aria-labelledby="progress-heading"
              className="ib-card p-5 sm:p-6 space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
                <div className="flex items-center gap-2">
                  <TrendingUp
                    className="w-4 h-4 text-[var(--accent-primary)]"
                    aria-hidden="true"
                  />
                  <h2
                    id="progress-heading"
                    className="text-base sm:text-lg font-semibold text-[var(--ink-primary)]"
                  >
                    Score Progress Over Time
                  </h2>
                </div>
                <p className="text-xs text-[var(--ink-muted)]">
                  Real graded sessions only (sample previews excluded)
                </p>
              </div>

              <OverallScoreTrendChart
                gradedChronological={gradedChronological}
              />

              {/* Per-Criterion Averages & Trends */}
              <div
                id="history-criteria-breakdown"
                className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-[var(--border-hairline)]"
              >
                {behavioralAggs.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Behavioral Criteria (Average vs Latest)
                    </h3>
                    <ul className="space-y-2.5">
                      {behavioralAggs.map((c) => {
                        const delta =
                          c.count >= 2
                            ? Math.round((c.latest - c.first) * 10) / 10
                            : null;
                        const pct = Math.round((c.average / 4) * 100);
                        return (
                          <li key={`beh-${c.id}`} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-[var(--ink-primary)]">
                                {c.name}
                              </span>
                              <span className="font-mono text-[var(--ink-secondary)]">
                                avg {c.average.toFixed(1)} · latest {c.latest}/4
                                {delta !== null && delta !== 0 && (
                                  <span
                                    className={
                                      delta > 0
                                        ? "ml-1.5 text-[#166534] font-semibold"
                                        : "ml-1.5 text-[var(--danger-ink)] font-semibold"
                                    }
                                  >
                                    ({delta > 0 ? `+${delta}` : delta})
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[var(--accent-primary)]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {technicalAggs.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Technical Criteria (Average vs Latest)
                    </h3>
                    <ul className="space-y-2.5">
                      {technicalAggs.map((c) => {
                        const delta =
                          c.count >= 2
                            ? Math.round((c.latest - c.first) * 10) / 10
                            : null;
                        const pct = Math.round((c.average / 4) * 100);
                        return (
                          <li key={`tech-${c.id}`} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-[var(--ink-primary)]">
                                {c.name}
                              </span>
                              <span className="font-mono text-[var(--ink-secondary)]">
                                avg {c.average.toFixed(1)} · latest {c.latest}/4
                                {delta !== null && delta !== 0 && (
                                  <span
                                    className={
                                      delta > 0
                                        ? "ml-1.5 text-[#166534] font-semibold"
                                        : "ml-1.5 text-[var(--danger-ink)] font-semibold"
                                    }
                                  >
                                    ({delta > 0 ? `+${delta}` : delta})
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[var(--accent-primary)]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Session Cards List */}
          <section
            aria-labelledby="session-list-heading"
            className="space-y-3.5"
          >
            <h2
              id="session-list-heading"
              className="text-sm font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
            >
              Saved Sessions ({filteredSessions.length})
            </h2>

            {filteredSessions.length === 0 ? (
              <div
                id="history-filter-empty"
                className="ib-card p-8 text-center space-y-2"
              >
                <p className="text-sm font-medium text-[var(--ink-primary)]">
                  No saved sessions for this round filter.
                </p>
                <button
                  type="button"
                  onClick={() => setRoundFilter("all")}
                  className="text-xs font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  Show all rounds
                </button>
              </div>
            ) : (
              <ul id="history-session-list" className="space-y-3">
                {filteredSessions.map((session) => {
                  const fb = session.feedback;
                  const isDeleting = confirmDeleteId === session.id;
                  const modeIcon =
                    session.selectedMode === "coding"
                      ? Code2
                      : session.selectedMode === "voice"
                        ? Mic
                        : MessageSquareText;
                  const ModeIcon = modeIcon;

                  return (
                    <li
                      key={session.id}
                      id={`history-session-${session.id}`}
                      className="ib-card p-4 sm:p-5 space-y-3"
                    >
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-bold text-[var(--ink-primary)]">
                              {session.intake.company}:{" "}
                              {session.intake.roleTitle}
                            </h3>
                            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border border-[var(--border-hairline)]">
                              {ROUND_LABELS[session.intake.round]}
                            </span>
                            <span className="text-xs text-[var(--ink-muted)]">
                              {LEVEL_LABELS[session.intake.level]}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)]">
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              Updated {formatShortDate(session.updatedAt)}
                            </span>
                            {session.selectedMode && (
                              <span className="inline-flex items-center gap-1">
                                <ModeIcon
                                  className="w-3 h-3"
                                  aria-hidden="true"
                                />
                                {MODE_LABELS[session.selectedMode]}
                              </span>
                            )}
                            <span>
                              {session.brief
                                ? `Cited brief (${session.brief.sources.length} sources)`
                                : "Research skipped"}
                            </span>
                            {session.codingState?.problem && (
                              <span className="font-mono">
                                Problem: {session.codingState.problem.title}
                              </span>
                            )}
                            {fb?.hiddenTestsTotal !== undefined && (
                              <span className="font-mono">
                                Hidden tests: {fb.hiddenTestsPassed ?? 0}/
                                {fb.hiddenTestsTotal}
                              </span>
                            )}
                            {fb?.hintsUsedCount !== undefined && (
                              <span className="font-mono">
                                Hints: {fb.hintsUsedCount}/3
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Score Pill */}
                        <div className="shrink-0 self-start">
                          {fb ? (
                            fb.isSampleData ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-[var(--amber-bg)] border border-[var(--amber-border)] text-[var(--amber-ink)]">
                                SAMPLE, not graded
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-sm font-bold font-mono px-3 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-primary)]">
                                <Award
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                {fb.overallScore.toFixed(1)} / 4.0
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center text-xs font-medium px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border border-[var(--border-hairline)]">
                              In progress
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Actions Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]/70">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/session/${session.id}/brief`}
                            className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                          >
                            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                            {session.brief ? "View Brief" : "Plan & Setup"}
                          </Link>

                          {(session.plan ||
                            session.codingState ||
                            session.intake.round === "technical") && (
                            <Link
                              href={getPracticeHref(session)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-white text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                            >
                              <FileText
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                              {session.selectedMode === "coding"
                                ? "Open Coding"
                                : "Open Practice"}
                            </Link>
                          )}

                          {fb && (
                            <Link
                              href={`/session/${session.id}/feedback`}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-primary)] hover:opacity-90 transition-opacity"
                            >
                              <Award
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                              View Feedback
                            </Link>
                          )}
                        </div>

                        {isDeleting ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-[var(--danger-ink)]">
                              Delete this session?
                            </span>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-xs font-medium px-2.5 py-1 rounded-md border border-[var(--border-strong)] bg-white text-[var(--ink-secondary)] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              id={`history-confirm-delete-${session.id}`}
                              type="button"
                              onClick={() => {
                                deleteSession(session.id);
                                setConfirmDeleteId(null);
                              }}
                              className="text-xs font-semibold px-2.5 py-1 rounded-md bg-[#be123c] text-white hover:bg-[#9f1239] cursor-pointer"
                            >
                              Confirm delete
                            </button>
                          </div>
                        ) : (
                          <button
                            id={`history-delete-${session.id}`}
                            type="button"
                            onClick={() => setConfirmDeleteId(session.id)}
                            aria-label={`Delete ${session.intake.company} ${session.intake.roleTitle} session`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--danger-ink)] px-2 py-1 rounded-md hover:bg-[var(--danger-bg)] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
