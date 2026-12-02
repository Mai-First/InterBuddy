import { IntakeForm } from "@/components/IntakeForm";

export default function HomePage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-8">
      <div className="mb-8 sm:mb-10 space-y-3">
        <h1 className="text-3xl sm:text-4xl font-bold text-[var(--ink-primary)] tracking-tight leading-tight">
          Prepare for your upcoming interview
        </h1>
        <p className="text-base text-[var(--ink-secondary)] max-w-2xl leading-relaxed">
          Enter your target company and round. InterBuddy researches what that
          interview is actually like from verified public sources, never invented
          stats or ungrounded advice, so you can practice with confidence.
        </p>
      </div>

      <IntakeForm />
    </div>
  );
}
