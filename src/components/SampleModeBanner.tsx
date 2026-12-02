"use client";

import { FlaskConical } from "lucide-react";
import { useSampleMode } from "@/lib/sample/use-sample-mode";

export function SampleModeBanner() {
  const sampleMode = useSampleMode();

  if (!sampleMode) return null;

  return (
    <div
      id="sample-mode-banner"
      role="status"
      aria-live="polite"
      className="border-b border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber-ink)]"
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2.5 flex items-center gap-2.5 text-xs sm:text-sm">
        <FlaskConical className="w-4 h-4 shrink-0" aria-hidden="true" />
        <p className="leading-snug">
          <strong className="font-semibold">SAMPLE DATA MODE:</strong>{" "}
          Showing obviously fake placeholder responses for preview walkthroughs,
          not real research or live Gemini output. Unset{" "}
          <code className="font-mono text-[11px] bg-white/70 px-1 py-0.5 rounded">
            INTERBUDDY_SAMPLE_MODE
          </code>{" "}
          and configure{" "}
          <code className="font-mono text-[11px] bg-white/70 px-1 py-0.5 rounded">
            GEMINI_API_KEY
          </code>{" "}
          for live coaching.
        </p>
      </div>
    </div>
  );
}
