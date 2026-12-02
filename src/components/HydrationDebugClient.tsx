"use client";

import { useEffect, useState } from "react";

export function HydrationDebugClient() {
  const [count, setCount] = useState(0);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHydrated(true);
  }, []);

  return (
    <section className="ib-card p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-[var(--ink-primary)]">
          1. React Client Hydration Test
        </h2>
        <span
          id="debug-react-status"
          className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${
            hydrated
              ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] border-[var(--accent-border)]"
              : "bg-[var(--danger-bg)] text-[var(--danger-ink)] border-[var(--danger-border)]"
          }`}
        >
          {hydrated ? "React Hydrated: YES" : "React Hydrated: NO"}
        </span>
      </div>

      <p className="text-sm text-[var(--ink-secondary)]">
        Click the button below. If React hydrated properly, the counter increments immediately.
      </p>

      <div className="flex items-center gap-4">
        <button
          id="debug-react-btn"
          type="button"
          onClick={() => setCount((c) => c + 1)}
          className="ib-btn-primary"
        >
          Increment React Counter
        </button>
        <span className="font-mono text-lg font-bold text-[var(--ink-primary)]">
          Count: <span id="debug-react-count">{count}</span>
        </span>
      </div>
    </section>
  );
}
