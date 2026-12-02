import { Suspense } from "react";
import type { Metadata } from "next";
import { MockInterviewView } from "@/components/MockInterviewView";

export const metadata: Metadata = {
  title: "Mock Interview Practice: InterBuddy",
  description:
    "Live interactive mock interview with tailored questions, natural follow-ups, and per-question timing.",
};

async function InterviewPageContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <MockInterviewView sessionId={id} />;
}

export default function InterviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[var(--ink-muted)]">
          Loading mock interview room...
        </div>
      }
    >
      <InterviewPageContent params={params} />
    </Suspense>
  );
}
