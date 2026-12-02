"use client";

import { useEffect, useRef } from "react";
import { AlertCircle, KeyRound, RefreshCw, Timer } from "lucide-react";
import type { ApiErrorPayload } from "@/lib/types/interview";

interface ErrorBannerProps {
  error: ApiErrorPayload;
  onRetry?: () => void;
  retryDisabled?: boolean;
}

export function ErrorBanner({
  error,
  onRetry,
  retryDisabled,
}: ErrorBannerProps) {
  const bannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bannerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [error]);

  const isMissingKey = error.code === "MISSING_API_KEY";
  const isRateLimited = error.code === "RATE_LIMITED";

  const Icon = isMissingKey
    ? KeyRound
    : isRateLimited
      ? Timer
      : AlertCircle;

  const title = isMissingKey
    ? "Gemini API key required"
    : isRateLimited
      ? "Gemini API rate limit reached"
      : error.code === "NAVIGATION_TIMEOUT"
        ? "Navigation timed out"
        : error.code === "VALIDATION_ERROR"
          ? "Check your interview details"
          : "Something went wrong";

  return (
    <div
      ref={bannerRef}
      id="api-error-banner"
      role="alert"
      aria-live="assertive"
      className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 sm:p-5 text-[var(--danger-ink)]"
    >
      <div className="flex items-start gap-3">
        <Icon className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="flex-1 min-w-0 space-y-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-sm leading-relaxed">{error.message}</p>

          {isMissingKey && (
            <p className="text-xs leading-relaxed opacity-90">
              Copy <code className="font-mono px-1 py-0.5 rounded bg-white/70">.env.example</code>{" "}
              to <code className="font-mono px-1 py-0.5 rounded bg-white/70">.env.local</code>,
              set <code className="font-mono px-1 py-0.5 rounded bg-white/70">GEMINI_API_KEY</code>,
              and restart the Next.js dev server. Keys remain strictly server-side.
            </p>
          )}

          {isRateLimited && error.retryAfterSeconds && (
            <p className="text-xs opacity-90">
              Suggested wait before retrying: ~{error.retryAfterSeconds} seconds.
            </p>
          )}

          {onRetry && !isMissingKey && (
            <div className="pt-1">
              <button
                type="button"
                id="error-retry-button"
                onClick={onRetry}
                disabled={retryDisabled}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-white text-[var(--danger-ink)] border border-[var(--danger-border)] hover:bg-[#ffe4e6] transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Try again
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
