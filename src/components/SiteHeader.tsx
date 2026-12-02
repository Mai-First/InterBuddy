"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass } from "lucide-react";

const STEPS = [
  { id: "intake", label: "1. Intake", match: (p: string) => p === "/" },
  {
    id: "brief",
    label: "2. Research Brief",
    match: (p: string) => p.includes("/brief"),
  },
  {
    id: "practice",
    label: "3. Practice",
    match: (p: string) => p.includes("/interview") || p.includes("/coding"),
  },
  {
    id: "feedback",
    label: "4. Feedback",
    match: (p: string) => p.includes("/feedback"),
  },
];

export function SiteHeader() {
  const pathname = usePathname();
  // On normal http/https hosting pathname always starts with "/".
  // Inside blob: preview iframes, location.pathname may be "https://.../uuid",
  // which would otherwise cause an SSR-vs-client hydration mismatch on active step styling.
  const safePathname = pathname && pathname.startsWith("/") ? pathname : "/";

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 backdrop-blur-sm">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <Link
          href="/"
          prefetch={false}
          id="nav-brand-home"
          className="inline-flex items-center gap-2.5 text-[var(--ink-primary)] hover:opacity-90 transition-opacity"
        >
          <span className="w-8 h-8 rounded-lg bg-[var(--accent-primary)] text-white inline-flex items-center justify-center shadow-xs">
            <Compass className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-semibold text-base tracking-tight font-[family-name:var(--font-display)]">
            InterBuddy
          </span>
        </Link>

        <nav
          aria-label="Interview workflow steps"
          className="hidden md:flex items-center gap-1.5"
        >
          {STEPS.map((step) => {
            const active = step.match(safePathname);
            return (
              <span
                key={step.id}
                aria-current={active ? "step" : undefined}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] border border-[var(--accent-border)]"
                    : "text-[var(--ink-muted)]"
                }`}
              >
                {step.label}
              </span>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/"
            prefetch={false}
            id="nav-new-session"
            className="text-xs sm:text-sm font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)] px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-subtle)] transition-colors"
          >
            New Prep
          </Link>
        </div>
      </div>
    </header>
  );
}
