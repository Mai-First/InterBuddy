import type { Metadata } from "next";
import { HistoryView } from "@/components/HistoryView";

export const metadata: Metadata = {
  title: "Session History & Progress: InterBuddy",
  description:
    "Review saved mock interview sessions, track overall and per-criterion rubric scores over time, filter by round type, and manage local browser history.",
};

export default function HistoryPage() {
  return <HistoryView />;
}
