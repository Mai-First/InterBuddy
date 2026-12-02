import { Suspense } from "react";
import type { Metadata } from "next";
import { FeedbackReportView } from "@/components/FeedbackReportView";

export const metadata: Metadata = {
  title: "Interview Feedback & Rubric Score: InterBuddy",
  description:
    "Detailed 1–4 rubric breakdown with verbatim session evidence, top 3 improvements, and a grounded answer rewrite.",
};

async function FeedbackPageContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <FeedbackReportView sessionId={id} />;
}

export default function FeedbackPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[var(--ink-muted)]">
          Loading feedback report...
        </div>
      }
    >
      <FeedbackPageContent params={params} />
    </Suspense>
  );
}
