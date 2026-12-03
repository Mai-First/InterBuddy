import { AlertTriangle } from "lucide-react";

type DisclaimerVariant = "brief" | "skip" | "feedback";

interface ProcessDisclaimerBannerProps {
  variant: DisclaimerVariant;
  id?: string;
}

const MESSAGES: Record<DisclaimerVariant, string> = {
  brief:
    "Interview processes change. This brief is built from public sources and may be out of date. Always follow the instructions in your official interview invitation or recruiter emails.",
  skip:
    "Interview processes change. Practice questions here are general and not based on live company research. Always follow the instructions in your official interview invitation or recruiter emails.",
  feedback:
    "Interview processes change. This feedback is a practice estimate and may not reflect your company's current process. Always follow the instructions in your official interview invitation or recruiter emails.",
};

export function ProcessDisclaimerBanner({
  variant,
  id = "process-disclaimer-banner",
}: ProcessDisclaimerBannerProps) {
  return (
    <div
      id={id}
      role="note"
      aria-label="Important interview process disclaimer"
      className="rounded-xl border-2 border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3.5 text-sm text-[var(--danger-ink)] flex items-start gap-3"
    >
      <AlertTriangle
        className="w-5 h-5 mt-0.5 shrink-0 text-[var(--danger-ink)]"
        aria-hidden="true"
      />
      <p className="leading-relaxed font-medium">{MESSAGES[variant]}</p>
    </div>
  );
}
