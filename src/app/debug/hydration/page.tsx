import type { Metadata } from "next";
import { HydrationDebugClient } from "@/components/HydrationDebugClient";

export const metadata: Metadata = {
  title: "Hydration Diagnostics: InterBuddy",
  description: "Bisect page for verifying client JS execution and React hydration.",
};

export default function HydrationDebugPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold text-[var(--ink-primary)]">
          Hydration Bisect &amp; Diagnostics
        </h1>
        <p className="text-sm text-[var(--ink-secondary)]">
          Compares React hydration, plain external JavaScript, inline scripts, and{" "}
          <code className="font-mono">/_next/static</code> chunk loading.
        </p>
      </div>

      {/* Inline probe: tests whether inline scripts are permitted */}
      <script
        dangerouslySetInnerHTML={{
          __html: "window.__IB_INLINE_PROBE__ = true;",
        }}
      />

      {/* External vanilla JS probe: runs even if React or inline scripts fail */}
      <script src="/debug-external.js" defer />

      <HydrationDebugClient />

      <section className="ib-card p-6 space-y-4">
        <h2 className="text-base font-semibold text-[var(--ink-primary)]">
          2. Plain External JS Test (No React)
        </h2>
        <p className="text-sm text-[var(--ink-secondary)]">
          Wired by <code className="font-mono">/debug-external.js</code> without React.
        </p>
        <div className="flex items-center gap-4">
          <button
            id="debug-external-btn"
            type="button"
            className="ib-btn-secondary"
          >
            Increment External JS Counter
          </button>
          <span className="font-mono text-lg font-bold text-[var(--ink-primary)]">
            Count: <span id="debug-external-count">0</span>
          </span>
        </div>
      </section>

      <section className="ib-card p-6 space-y-3">
        <h2 className="text-base font-semibold text-[var(--ink-primary)]">
          3. Live Browser &amp; Network Diagnostics
        </h2>
        <pre
          id="debug-diagnostics-output"
          suppressHydrationWarning
          className="p-4 rounded-xl bg-[#18181b] text-[#e4e4e7] text-xs font-mono overflow-x-auto whitespace-pre-wrap"
        >
          Waiting for /debug-external.js to run...
        </pre>
      </section>
    </div>
  );
}
