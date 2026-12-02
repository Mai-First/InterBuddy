import { Suspense } from "react";
import type { Metadata } from "next";
import { CodingInterviewView } from "@/components/CodingInterviewView";

export const metadata: Metadata = {
  title: "Live Coding Mode: InterBuddy",
  description:
    "Original Python coding interview with Monaco editor, in-browser Pyodide execution, tiered hints, and live technical interviewer probing.",
};

async function CodingPageContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CodingInterviewView sessionId={id} />;
}

export default function CodingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[var(--ink-muted)]">
          Loading Live Coding workspace...
        </div>
      }
    >
      <CodingPageContent params={params} />
    </Suspense>
  );
}
