"use client";

import { useEffect, useRef } from "react";
import {
  AlertCircle,
  ArrowRight,
  KeyRound,
  RefreshCw,
  SearchX,
  Timer,
} from "lucide-react";
import type { ApiErrorPayload } from "@/lib/types/interview";

interface SecondaryAction {
  id: string;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

interface ErrorBannerProps {
  error: ApiErrorPayload;
  onRetry?: () => void;
  retryDisabled?: boolean;
  secondaryAction?: SecondaryAction;
}

export function ErrorBanner({
  error,
  onRetry,
  retryDisabled,
  secondaryAction,
}: ErrorBannerProps) {
  const bannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = bannerRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  }, [error]);

  const isMissingKey = error.code === "MISSING_API_KEY";
  const isSearchQuota = error.code === "SEARCH_QUOTA_EXCEEDED";
  const isDemoRateLimit = error.code === "DEMO_RATE_LIMIT";
  const isRateLimited = error.code === "RATE_LIMITED";

  const Icon = isMissingKey
    ? KeyRound
    : isSearchQuota
      ? SearchX
      : isRateLimited || isDemoRateLimit
        ? Timer
        : AlertCircle;

  const title = isMissingKey
    ? "Gemini API key required"
    : isSearchQuota
      ? "Google Search research unavailable on current quota"
      : isDemoRateLimit
        ? "Demo limit reached"
        : isRateLimited
          ? "Gemini API rate limit reached"
          : error.code === "PYTHON_RUNTIME_UNAVAILABLE"
            ? "Python runtime unavailable on server"
            : error.code === "NAVIGATION_TIMEOUT"
              ? "Navigation timed out"
              : error.code === "VALIDATION_ERROR"
                ? "Check your interview details"
                : "Something went wrong";

  const retryHint = (() => {
    if (!error.retryAfterSeconds || error.retryAfterSeconds <= 0) return null;
    if (error.retryAfterSeconds >= 120) {
      const minutes = Math.ceil(error.retryAfterSeconds / 60);
      return `Please try again in about ${minutes} minutes.`;
    }
    return `Suggested wait before retrying: ~${error.retryAfterSeconds} seconds.`;
  })();

  return (
    <div
      ref={bannerRef}
      id="api-error-banner"
      role="alert"
      aria-live="assertive"
      tabIndex={-1}
      className="rounded-xl border-2 border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 sm:p-5 text-[var(--danger-ink)] shadow-sm focus:outline-none focus:ring-2 focus:ring-[var(--danger-ink)] focus:ring-offset-2"
    >
      <div className="flex items-start gap-3">
        <Icon className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0 space-y-2.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-sm leading-relaxed">{error.message}</p>

          {isMissingKey && (
            <p className="text-xs leading-relaxed opacity-90">
              Set{" "}
              <code className="font-mono px-1 py-0.5 rounded bg-white/70">
                GEMINI_API_KEY
              </code>{" "}
              in your server environment (or copy{" "}
              <code className="font-mono px-1 py-0.5 rounded bg-white/70">
                .env.example
              </code>{" "}
              to{" "}
              <code className="font-mono px-1 py-0.5 rounded bg-white/70">
                .env.local
              </code>{" "}
              for local runs) and restart the server. Keys remain strictly server-side.
            </p>
          )}

          {(isRateLimited || isDemoRateLimit) && retryHint && (
            <p className="text-xs opacity-90">{retryHint}</p>
          )}

          {(secondaryAction || (onRetry && !isMissingKey)) && (
            <div className="pt-1 flex flex-wrap items-center gap-2.5">
              {secondaryAction && (
                <button
                  type="button"
                  id={secondaryAction.id}
                  onClick={secondaryAction.onClick}
                  disabled={secondaryAction.disabled}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-lg bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-primary-hover)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {secondaryAction.label}
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}

              {onRetry && !isMissingKey && (
                <button
                  type="button"
                  id="error-retry-button"
                  onClick={onRetry}
                  disabled={retryDisabled}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-white text-[var(--danger-ink)] border border-[var(--danger-border)] hover:bg-[#ffe4e6] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Try again
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
