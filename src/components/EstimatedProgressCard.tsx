"use client";

import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Circle, Clock, Loader2 } from "lucide-react";

export interface ProgressStep {
  label: string;
  afterSeconds: number;
}

interface EstimatedProgressCardProps {
  id: string;
  title: string;
  subtitle?: string;
  estimateNote: string;
  steps: ProgressStep[];
  action?: {
    id: string;
    label: string;
    onClick: () => void;
  };
}

function formatElapsed(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function EstimatedProgressCard({
  id,
  title,
  subtitle,
  estimateNote,
  steps,
  action,
}: EstimatedProgressCardProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  let activeStepIndex = 0;
  for (let i = 0; i < steps.length; i += 1) {
    if (elapsedSeconds >= steps[i].afterSeconds) {
      activeStepIndex = i;
    }
  }

  return (
    <div
      id={id}
      role="status"
      aria-live="polite"
      className="ib-card p-6 sm:p-7 space-y-5 border-[var(--accent-primary)]/30"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Loader2
            className="w-5 h-5 mt-0.5 animate-spin text-[var(--accent-primary)] shrink-0"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              {title}
            </h2>
            {subtitle && (
              <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
                {subtitle}
              </p>
            )}
            <p className="text-xs font-medium text-[var(--accent-primary)] pt-0.5">
              {estimateNote}
            </p>
          </div>
        </div>

        <div
          id={`${id}-timer`}
          className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold px-3 py-1.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-primary)] shrink-0 self-start"
        >
          <Clock
            className="w-3.5 h-3.5 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          Elapsed {formatElapsed(elapsedSeconds)}
        </div>
      </div>

      {/* Scheduled step indicators */}
      <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        {steps.map((step, idx) => {
          const isCompleted = idx < activeStepIndex;
          const isActive = idx === activeStepIndex;
          return (
            <li
              key={step.label}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 border ${
                isActive
                  ? "bg-[var(--accent-soft)] border-[var(--accent-primary)]/30 text-[var(--accent-primary)] font-semibold"
                  : isCompleted
                    ? "bg-[var(--bg-subtle)]/70 border-[var(--border-hairline)] text-[var(--ink-primary)]"
                    : "bg-white border-[var(--border-hairline)] text-[var(--ink-muted)]"
              }`}
            >
              {isCompleted ? (
                <CheckCircle2
                  className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0"
                  aria-hidden="true"
                />
              ) : isActive ? (
                <Loader2
                  className="w-3.5 h-3.5 animate-spin shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <Circle
                  className="w-3.5 h-3.5 opacity-50 shrink-0"
                  aria-hidden="true"
                />
              )}
              <span>{step.label}</span>
            </li>
          );
        })}
      </ol>

      {action && (
        <div className="pt-1 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)]">
          <p className="text-xs text-[var(--ink-muted)]">
            Want to jump straight into practice without waiting?
          </p>
          <button
            id={action.id}
            type="button"
            onClick={action.onClick}
            className="ib-btn-secondary !py-2 !px-3.5 text-xs"
          >
            {action.label}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
