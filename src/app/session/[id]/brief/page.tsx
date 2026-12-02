import { Suspense } from "react";
import type { Metadata } from "next";
import { ResearchBriefView } from "@/components/ResearchBriefView";

export const metadata: Metadata = {
  title: "Interview Research Brief: InterBuddy",
  description:
    "Citation-backed interview research brief sourced from official company prep guides and candidate reports.",
};

async function BriefPageContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ResearchBriefView sessionId={id} />;
}

export default function BriefPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[var(--ink-muted)]">
          Loading interview brief...
        </div>
      }
    >
      <BriefPageContent params={params} />
    </Suspense>
  );
}
