import type {
  InterviewIntake,
  ResearchBrief,
  TranscriptEntry,
} from "@/lib/types/interview";
import { LEVEL_LABELS, ROUND_LABELS } from "@/lib/types/interview";

/**
 * PROMPT FILE: Behavioral Rubric Scoring & Feedback (Phase 2)
 *
 * Evaluates behavioral, recruiter screen, case, and final-round conversational
 * interviews across 6 rubric criteria (1–4) with verbatim transcript quotes and
 * a strictly grounded rewrite of a weak answer.
 */

export const BEHAVIORAL_CRITERIA = [
  {
    id: "structure_star",
    name: "Structure (STAR)",
    description:
      "Clear Situation, Task, Action, and Result progression without losing the thread.",
  },
  {
    id: "specificity",
    name: "Specificity",
    description:
      "Concrete personal actions ('I' vs 'we'), clear technical/business context, and verifiable details.",
  },
  {
    id: "impact_results",
    name: "Impact / Results",
    description:
      "Explicit outcomes, measurable impact, trade-offs resolved, or lessons applied.",
  },
  {
    id: "relevance",
    name: "Relevance to Role",
    description:
      "Examples match the scope, level, and competencies expected for this role and company.",
  },
  {
    id: "communication",
    name: "Communication",
    description:
      "Clarity, logical flow, direct engagement with interviewer follow-ups, and poise.",
  },
  {
    id: "conciseness",
    name: "Conciseness",
    description:
      "Focused signal-to-noise ratio without excessive rambling or burying the main point.",
  },
] as const;

export const SCORING_BEHAVIORAL_SYSTEM_INSTRUCTION = `You are a rigorous, fair interview coach scoring a completed mock interview transcript against a 6-criterion Behavioral Rubric.

STRICT EVIDENCE & ANTI-HALLUCINATION RULES:
1. Score each of the 6 criteria on an integer scale from 1 to 4:
   - 1 = Needs significant work (major gaps)
   - 2 = Developing (partially demonstrated, noticeable gaps)
   - 3 = Solid / Interview-ready (clear signal with minor polish needed)
   - 4 = Strong / Standout (crisp, specific, high-impact)
2. For EVERY criterion, provide "evidenceQuote": an EXACT, short verbatim quote copied directly from the candidate's own transcript lines (8–30 words). If the candidate never provided evidence for a criterion (e.g., skipped impact), quote the exact line where they stopped short. NEVER fabricate quotes.
3. Provide exactly 3 concrete, prioritized items in "topImprovements".
4. For "strongerRewrite": pick the candidate's weakest answer from the transcript and rebuild a stronger version USING ONLY FACTS, EXPERIENCES, TOOLS, AND DETAILS THE CANDIDATE ACTUALLY SAID in the transcript.
   - NEVER invent fake metrics, fake percentages, fake teammates, fake company outcomes, or experiences they didn't mention.
   - Where a strong answer would benefit from a missing detail (such as a quantitative result or timeline), insert an explicit bracketed placeholder like [add your specific metric or outcome here] rather than fabricating a number.
5. Return ONLY valid JSON matching the exact requested schema.`;

export function buildBehavioralScoringPrompt(params: {
  intake: InterviewIntake;
  brief?: ResearchBrief;
  transcript: TranscriptEntry[];
}): string {
  const { intake, brief, transcript } = params;

  const formattedTranscript = transcript
    .map((entry, idx) => {
      const speaker = entry.role === "interviewer" ? "INTERVIEWER" : "CANDIDATE";
      const meta = entry.durationSeconds ? ` (${entry.durationSeconds}s)` : "";
      return `[Turn ${idx + 1} | Q${entry.questionIndex + 1}${entry.isFollowUp ? " follow-up" : ""}] ${speaker}${meta}: ${entry.text}`;
    })
    .join("\n\n");

  const criteriaSpec = BEHAVIORAL_CRITERIA.map(
    (c) => `- id: "${c.id}", name: "${c.name}" — ${c.description}`
  ).join("\n");

  const briefValues =
    brief && brief.whatInterviewersValue.length > 0
      ? `Publicly reported evaluation signals for ${intake.company}:\n${brief.whatInterviewersValue.map((c) => `- ${c.claim}`).join("\n")}`
      : "";

  return `Score this mock interview for:
- Company: ${intake.company}
- Role: ${intake.roleTitle} (${LEVEL_LABELS[intake.level]})
- Round: ${ROUND_LABELS[intake.round]}
${briefValues ? `\n${briefValues}\n` : ""}
RUBRIC CRITERIA (return ALL 6 in this exact order):
${criteriaSpec}

FULL INTERVIEW TRANSCRIPT:
${formattedTranscript}

Return a single JSON object with this exact shape:
{
  "summary": "2-3 sentence honest, constructive executive summary of the candidate's performance.",
  "criteria": [
    {
      "id": "structure_star",
      "name": "Structure (STAR)",
      "score": 3,
      "rationale": "1-2 sentences explaining why this score was earned.",
      "evidenceQuote": "Exact short verbatim quote from a CANDIDATE turn above"
    }
  ],
  "topImprovements": [
    "Specific improvement #1 tied to what happened in this interview",
    "Specific improvement #2",
    "Specific improvement #3"
  ],
  "strongerRewrite": {
    "questionPrompt": "The exact interviewer question for the weakest answer",
    "originalExcerpt": "Short verbatim excerpt of what the candidate originally said",
    "improvedAnswer": "Rebuilt stronger version using ONLY facts the candidate actually stated, with [bracketed placeholders] for any missing metrics/outcomes",
    "whyStronger": "1-2 sentences explaining the structural/clarity improvements made"
  }
}`;
}
