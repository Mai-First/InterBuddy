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

const SAMPLE_BEHAVIORAL_FOLLOWUPS = [
  (snippet: string) =>
    `[SAMPLE DATA] On the scoping detail you shared ("${snippet}"), what trade-off did you make first, and how did you align stakeholders around it?`,
  (snippet: string) =>
    `[SAMPLE DATA] Hearing "${snippet}", what concrete evidence or data helped resolve the disagreement, and what would you do differently next time?`,
  (snippet: string) =>
    `[SAMPLE DATA] Following up on "${snippet}", what permanent process or technical safeguard did you put in place so that issue would not recur?`,
  (snippet: string) =>
    `[SAMPLE DATA] Building on "${snippet}", what would you prioritize in your first 60 days to create measurable impact in this role?`,
];

const SAMPLE_TECHNICAL_FOLLOWUPS = [
  (snippet: string) =>
    `[SAMPLE DATA] Focusing on "${snippet}", what bottleneck or failure mode worried you most, and how did you validate your design under load?`,
  (snippet: string) =>
    `[SAMPLE DATA] Regarding "${snippet}", which metrics or logs would you inspect first to rule out downstream dependencies vs. application code?`,
  (snippet: string) =>
    `[SAMPLE DATA] You mentioned "${snippet}". How would your time and space complexity change if the input grew by 100x?`,
  (snippet: string) =>
    `[SAMPLE DATA] Thinking about "${snippet}", which subtle edge case would be hardest to catch with unit tests alone?`,
];

export function buildSampleInterviewerTurn(params: {
  intake?: InterviewIntake;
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
  const {
    intake,
    plan,
    transcript,
    currentQuestionIndex,
    followUpsAskedForCurrentQuestion,
  } = params;

  const lastCandidate = [...transcript]
    .reverse()
    .find((t) => t.role === "candidate");
  const rawSnippet = (lastCandidate?.text ?? "that point")
    .replace(/\s+/g, " ")
    .trim();
  const snippet =
    rawSnippet.length > 70 ? `${rawSnippet.slice(0, 67)}...` : rawSnippet;

  const isLastQuestion = currentQuestionIndex >= plan.questions.length - 1;
  const isTechnical = intake?.round === "technical";

  if (followUpsAskedForCurrentQuestion === 0) {
    const templates = isTechnical
      ? SAMPLE_TECHNICAL_FOLLOWUPS
      : SAMPLE_BEHAVIORAL_FOLLOWUPS;
    const template = templates[currentQuestionIndex % templates.length];
    return {
      action: "follow_up",
      message: template(snippet),
      nextQuestionIndex: currentQuestionIndex,
      nextFollowUpCount: 1,
    };
  }

  if (isLastQuestion) {
    return {
      action: "complete",
      message:
        "[SAMPLE DATA] Thanks for walking through all four sample questions. Click 'Score My Interview' below to preview the ungraded sample feedback layout.",
      nextQuestionIndex: currentQuestionIndex,
      nextFollowUpCount: 0,
    };
  }

  const nextIdx = currentQuestionIndex + 1;
  const nextQ = plan.questions[nextIdx];
  const transitions = [
    "Thanks for unpacking that trade-off.",
    "Appreciate the context on how you navigated that.",
    "Helpful walkthrough of what changed afterward.",
  ];
  const transition = transitions[currentQuestionIndex % transitions.length];

  return {
    action: "next_question",
    message: `[SAMPLE DATA] ${transition} Let's move to Question ${nextIdx + 1}: ${nextQ.prompt}`,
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

  const criteria = baseCriteria.map((c, idx) => ({
    id: c.id,
    name: c.name,
    // Score is intentionally ignored in the UI when isSampleData is true ("SAMPLE, not graded").
    score: 1,
    rationale: `[SAMPLE DATA, NOT GRADED] Placeholder feedback card for ${c.name}. Sample mode does not evaluate answer quality; unset INTERBUDDY_SAMPLE_MODE and add GEMINI_API_KEY for real rubric scoring.`,
    evidenceQuote: pickQuote(idx),
  }));

  const firstInterviewerQ =
    transcript.find((t) => t.role === "interviewer")?.text ??
    "Sample interview question";
  const weakestExcerpt = pickQuote(candidateTurns.length - 1);

  return {
    generatedAt: new Date().toISOString(),
    rubricType,
    overallScore: 1,
    isSampleData: true,
    summary: `[SAMPLE DATA, NOT GRADED] Placeholder feedback layout for ${intake.company}: ${intake.roleTitle}. Sample mode does not grade your answers. Connect a real GEMINI_API_KEY in .env.local (with INTERBUDDY_SAMPLE_MODE unset) for genuine rubric scoring.`,
    criteria,
    topImprovements: [
      "[SAMPLE DATA] Placeholder improvement 1: in live mode, Gemini lists prioritized improvements based on your actual answers.",
      "[SAMPLE DATA] Placeholder improvement 2: live mode checks trade-offs, specificity, and role alignment.",
      "[SAMPLE DATA] Placeholder improvement 3: live mode highlights concrete metrics or outcomes that were missing.",
    ],
    strongerRewrite: {
      questionPrompt: firstInterviewerQ.slice(0, 220),
      originalExcerpt: weakestExcerpt,
      improvedAnswer: `[SAMPLE DATA, NOT GRADED] Placeholder rewrite preview quoting your input ("${weakestExcerpt}"). In live mode, Gemini rebuilds a weak answer strictly from facts you actually stated without inventing experiences.`,
      whyStronger:
        "[SAMPLE DATA] Placeholder explanation showing where InterBuddy highlights structural improvements in live mode.",
    },
    disclaimer: `SAMPLE DATA (NOT GRADED): This is placeholder walkthrough output, not a real score and not how ${intake.company} actually scores.`,
    ...(hintsRevealed !== undefined
      ? { hintsUsedCount: hintsRevealed.length }
      : {}),
    ...(hiddenTestsTotal !== undefined && hiddenTestsTotal > 0
      ? { hiddenTestsPassed, hiddenTestsTotal }
      : {}),
  };
}
