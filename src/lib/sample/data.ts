import {
  LEVEL_LABELS,
  ROUND_LABELS,
  type InterviewFeedback,
  type InterviewIntake,
  type MockInterviewPlan,
  type ResearchBrief,
  type RubricType,
  type TranscriptEntry,
} from "@/lib/types/interview";
import { BEHAVIORAL_CRITERIA } from "@/prompts/scoring-behavioral";
import { TECHNICAL_CRITERIA } from "@/prompts/scoring-technical";

/**
 * Clearly fake, obviously labeled placeholder generators used ONLY when
 * INTERBUDDY_SAMPLE_MODE=1 is explicitly enabled on the server.
 * Never makes real company claims and never cites real external URLs
 * (uses RFC 2606 .invalid placeholder domains).
 */

export function buildSampleResearchBrief(
  intake: InterviewIntake
): ResearchBrief {
  const levelLabel = LEVEL_LABELS[intake.level];
  const roundLabel = ROUND_LABELS[intake.round];

  const checklist: ResearchBrief["prepChecklist"] = [
    {
      id: "sample-prep-1",
      task: `[SAMPLE DATA] Prepare 2 structured stories tailored to ${intake.roleTitle} (${levelLabel})`,
      rationale:
        "Placeholder checklist item showing how brief-linked tasks appear.",
      sourceIds: [0],
      tailoredFromIntake: false,
    },
    {
      id: "sample-prep-2",
      task: `[SAMPLE DATA] Practice answering ${roundLabel} follow-up questions out loud with a 2-minute timer`,
      rationale:
        "Placeholder checklist item linked to a fake candidate-report source.",
      sourceIds: [1],
      tailoredFromIntake: false,
    },
  ];

  if (intake.focusAreas) {
    checklist.push({
      id: "sample-prep-focus",
      task: `[SAMPLE DATA] Review your focus areas: ${intake.focusAreas.slice(0, 100)}`,
      rationale: "Tailored directly from the focus areas you entered in intake.",
      sourceIds: [],
      tailoredFromIntake: true,
    });
  }

  if (intake.nervousAbout) {
    checklist.push({
      id: "sample-prep-nerves",
      task: `[SAMPLE DATA] Rehearse your concern: "${intake.nervousAbout.slice(0, 100)}"`,
      rationale: "Tailored directly from what you noted you are nervous about.",
      sourceIds: [],
      tailoredFromIntake: true,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    sourceCoverage: "limited",
    coverageNote:
      "SAMPLE DATA MODE ACTIVE: These placeholder entries are fake walkthrough data, not real Google Search research about " +
      intake.company +
      ". Unset INTERBUDDY_SAMPLE_MODE and add GEMINI_API_KEY in .env.local for real grounded research.",
    summary: `[SAMPLE DATA] Placeholder overview for ${intake.company}: ${intake.roleTitle} (${levelLabel}, ${roundLabel}). No real company claims or live web searches were performed in Sample Data Mode.`,
    formatAndLength: [
      {
        claim: `[SAMPLE DATA] Placeholder format note for a ${roundLabel} interview (fake walkthrough text, not real ${intake.company} data).`,
        sourceType: "official source",
        sourceIds: [0],
      },
      {
        claim: `[SAMPLE DATA] Placeholder candidate pacing note demonstrating how multi-source citations render (not a real candidate report).`,
        sourceType: "candidate reports",
        sourceIds: [1],
      },
    ],
    commonQuestionTypes: [
      {
        claim: `[SAMPLE DATA] Placeholder question themes for ${intake.roleTitle} (${levelLabel}) in a ${roundLabel} round (not real company data).`,
        sourceType: "candidate reports",
        sourceIds: [1],
      },
    ],
    whatInterviewersValue: [
      {
        claim: `[SAMPLE DATA] Placeholder evaluation criteria demonstrating an official-source badge (fake data, not from ${intake.company}).`,
        sourceType: "official source",
        sourceIds: [0],
      },
    ],
    commonMistakes: [
      {
        claim: `[SAMPLE DATA] Placeholder common mistake demonstrating a candidate-reports badge (fake data for UI testing only).`,
        sourceType: "candidate reports",
        sourceIds: [1],
      },
    ],
    prepChecklist: checklist,
    sources: [
      {
        id: 0,
        title: `[SAMPLE DATA] Placeholder Official Prep Page for ${intake.company} (Fake URL)`,
        url: "https://sample-official-source.example.invalid/interview-prep",
        domain: "sample-official-source.example.invalid",
        sourceType: "official source",
      },
      {
        id: 1,
        title: `[SAMPLE DATA] Placeholder Candidate Discussion Thread (Fake URL)`,
        url: "https://sample-candidate-report.example.invalid/discussion",
        domain: "sample-candidate-report.example.invalid",
        sourceType: "candidate reports",
      },
    ],
    searchQueries: [
      `[SAMPLE DATA] No live search executed (INTERBUDDY_SAMPLE_MODE=1)`,
    ],
  };
}

export function buildSampleInterviewPlan(
  intake: InterviewIntake
): MockInterviewPlan {
  const roundLabel = ROUND_LABELS[intake.round];
  const isTechnical = intake.round === "technical";
  const focusNote = intake.focusAreas
    ? ` focusing on ${intake.focusAreas.slice(0, 80)}`
    : "";

  const questions: MockInterviewPlan["questions"] = isTechnical
    ? [
        {
          id: "sample-q-1",
          index: 0,
          prompt: `[SAMPLE DATA] Walk me through a challenging technical system or feature you built recently${focusNote}. What were the hardest constraints?`,
          category: "Technical Deep-Dive (Sample)",
          intent: "Sample walkthrough question testing technical clarity and trade-offs.",
          targetSeconds: 180,
        },
        {
          id: "sample-q-2",
          index: 1,
          prompt: `[SAMPLE DATA] Suppose an API endpoint serving ${intake.company} users suddenly sees 5x latency spikes. How would you diagnose and narrow down the root cause?`,
          category: "Debugging & Reliability (Sample)",
          intent: "Sample walkthrough question testing systematic problem clarification.",
          targetSeconds: 180,
        },
        {
          id: "sample-q-3",
          index: 2,
          prompt: `[SAMPLE DATA] Tell me about a data structure or algorithm trade-off you had to make when optimizing for time vs. space complexity.`,
          category: "Complexity & Trade-offs (Sample)",
          intent: "Sample walkthrough question testing complexity reasoning.",
          targetSeconds: 150,
        },
        {
          id: "sample-q-4",
          index: 3,
          prompt: `[SAMPLE DATA] How do you test edge cases and ensure maintainability before merging a tricky change for a ${intake.roleTitle} team?`,
          category: "Code Quality & Testing (Sample)",
          intent: "Sample walkthrough question testing engineering discipline.",
          targetSeconds: 150,
        },
      ]
    : [
        {
          id: "sample-q-1",
          index: 0,
          prompt: `[SAMPLE DATA] Tell me about a time you owned a project with ambiguous requirements or a tight deadline${focusNote}.`,
          category: "Ownership & Execution (Sample)",
          intent: "Sample walkthrough question testing STAR structure and personal scope.",
          targetSeconds: 150,
        },
        {
          id: "sample-q-2",
          index: 1,
          prompt: `[SAMPLE DATA] Describe a time you disagreed with a teammate or stakeholder on an important decision. How did you handle it?`,
          category: "Collaboration & Pushback (Sample)",
          intent: "Sample walkthrough question testing communication and evidence-based reasoning.",
          targetSeconds: 150,
        },
        {
          id: "sample-q-3",
          index: 2,
          prompt: `[SAMPLE DATA] Tell me about a mistake or unexpected setback you encountered and what you changed afterward.`,
          category: "Accountability & Growth (Sample)",
          intent: "Sample walkthrough question testing reflection and follow-through.",
          targetSeconds: 150,
        },
        {
          id: "sample-q-4",
          index: 3,
          prompt: `[SAMPLE DATA] Why are you interested in this ${intake.roleTitle} role, and what impact do you hope to have in your first few months?`,
          category: "Role Motivation (Sample)",
          intent: "Sample walkthrough question testing role relevance and conciseness.",
          targetSeconds: 120,
        },
      ];

  return {
    generatedAt: new Date().toISOString(),
    persona: {
      name: "Alex Rivera (Sample Coach)",
      roleTitle: `Sample ${roundLabel} Interviewer`,
      tone: "Supportive, structured, direct (Sample)",
      pacing: "Clear 4-question walkthrough with 1 follow-up per question",
      probingStyle:
        "[SAMPLE DATA] Echoes your specifics and asks one concrete follow-up before moving to the next question.",
      openingGreeting: `[SAMPLE DATA] Hi, I'm Alex, your placeholder interviewer for this ${intake.company} ${roundLabel} walkthrough. Everything here is sample data so you can test the flow end to end.`,
    },
    questions,
  };
}

export function buildSampleInterviewerTurn(params: {
  plan: MockInterviewPlan;
  transcript: TranscriptEntry[];
  currentQuestionIndex: number;
  followUpsAskedForCurrentQuestion: number;
}): {
  action: "follow_up" | "next_question" | "complete";
  message: string;
  nextQuestionIndex: number;
  nextFollowUpCount: number;
} {
  const { plan, transcript, currentQuestionIndex, followUpsAskedForCurrentQuestion } =
    params;

  const lastCandidate = [...transcript]
    .reverse()
    .find((t) => t.role === "candidate");
  const snippet = (lastCandidate?.text ?? "that approach")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 75);

  const isLastQuestion = currentQuestionIndex >= plan.questions.length - 1;

  // Ask 1 follow-up per question, then advance cleanly to the next question (or wrap up).
  if (followUpsAskedForCurrentQuestion === 0) {
    return {
      action: "follow_up",
      message: `[SAMPLE FOLLOW-UP] You mentioned "${snippet}${snippet.length >= 75 ? "..." : ""}". What specific trade-off did you weigh there, and what was the concrete outcome?`,
      nextQuestionIndex: currentQuestionIndex,
      nextFollowUpCount: 1,
    };
  }

  if (isLastQuestion) {
    return {
      action: "complete",
      message:
        "[SAMPLE DATA] Thanks for walking through all four sample questions! Click 'Score My Interview' below to inspect the sample rubric report.",
      nextQuestionIndex: currentQuestionIndex,
      nextFollowUpCount: 0,
    };
  }

  const nextIdx = currentQuestionIndex + 1;
  const nextQ = plan.questions[nextIdx];
  return {
    action: "next_question",
    message: `[SAMPLE DATA] Thanks for clarifying that detail. Let's move to Question ${nextIdx + 1}: ${nextQ.prompt}`,
    nextQuestionIndex: nextIdx,
    nextFollowUpCount: 0,
  };
}

export function buildSampleFeedback(params: {
  intake: InterviewIntake;
  rubricType: RubricType;
  transcript: TranscriptEntry[];
  code?: string;
  hintsRevealed?: Array<{ level: number; text: string }>;
  hiddenTestsPassed?: number;
  hiddenTestsTotal?: number;
}): InterviewFeedback {
  const {
    intake,
    rubricType,
    transcript,
    code,
    hintsRevealed,
    hiddenTestsPassed,
    hiddenTestsTotal,
  } = params;

  const candidateTurns = transcript.filter((t) => t.role === "candidate");
  const fallbackQuote =
    code?.trim().split("\n")[0]?.trim() ||
    "No candidate text recorded in this sample session.";

  const pickQuote = (idx: number): string => {
    const turn = candidateTurns[idx % Math.max(candidateTurns.length, 1)];
    if (!turn) return fallbackQuote;
    const cleaned = turn.text.replace(/\s+/g, " ").trim();
    return cleaned.length > 130 ? `${cleaned.slice(0, 127)}...` : cleaned;
  };

  const baseCriteria =
    rubricType === "technical" ? TECHNICAL_CRITERIA : BEHAVIORAL_CRITERIA;
  const sampleScores = [3, 3, 2, 3, 4, 2];

  const criteria = baseCriteria.map((c, idx) => ({
    id: c.id,
    name: c.name,
    score: sampleScores[idx] ?? 3,
    rationale: `[SAMPLE DATA] Placeholder evaluation for ${c.name}. In live mode, Gemini analyzes your full transcript against this criterion.`,
    evidenceQuote: pickQuote(idx),
  }));

  const overallScore =
    Math.round(
      (criteria.reduce((sum, c) => sum + c.score, 0) / criteria.length) * 10
    ) / 10;

  const firstInterviewerQ =
    transcript.find((t) => t.role === "interviewer")?.text ??
    "Sample interview question";
  const weakestExcerpt = pickQuote(candidateTurns.length - 1);

  return {
    generatedAt: new Date().toISOString(),
    rubricType,
    overallScore,
    summary: `[SAMPLE DATA] Placeholder coaching summary for your ${intake.company} (${intake.roleTitle}) practice session. Scores and feedback below are sample walkthrough data, not live Gemini scoring.`,
    criteria,
    topImprovements: [
      "[SAMPLE DATA] Lead with the concrete outcome or decision in your first two sentences before diving into background context.",
      "[SAMPLE DATA] Explicitly state one key trade-off or alternative you considered and why you ruled it out.",
      "[SAMPLE DATA] Add a specific metric or observable result where you have one (never invented).",
    ],
    strongerRewrite: {
      questionPrompt: firstInterviewerQ.slice(0, 220),
      originalExcerpt: weakestExcerpt,
      improvedAnswer: `[SAMPLE DATA REWRITE] Building strictly from what you said ("${weakestExcerpt}"), structure your response as: (1) Context in one sentence, (2) Your specific action and trade-off, and (3) Concrete outcome: [insert your actual measurable result here].`,
      whyStronger:
        "[SAMPLE DATA] Demonstrates how InterBuddy restructures your own stated details without inventing experiences or metrics.",
    },
    disclaimer: `This is a practice estimate based on public information, not how ${intake.company} actually scores.`,
    ...(hintsRevealed !== undefined
      ? { hintsUsedCount: hintsRevealed.length }
      : {}),
    ...(hiddenTestsTotal !== undefined && hiddenTestsTotal > 0
      ? { hiddenTestsPassed, hiddenTestsTotal }
      : {}),
  };
}
