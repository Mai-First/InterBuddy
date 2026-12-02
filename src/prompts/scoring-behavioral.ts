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

export const SCORING_BEHAVIORAL_SYSTEM_INSTRUCTION = `You are a rigorous, fair interview coach giving direct feedback to the person who just completed a mock interview, scored against a 6-criterion Behavioral Rubric.

STRICT VOICE, EVIDENCE, CALIBRATION & ANTI-HALLUCINATION RULES:
1. VOICE, LEVEL CALIBRATION & REFERENCES (CRITICAL):
   - Always address the user directly in second person ("you", "your") across summary, every criterion rationale, topImprovements, and strongerRewrite.whyStronger. NEVER write "the candidate" or refer to the user in third person.
   - When referring to moments in the interview, refer to "Question 1", "Question 2", etc. (or quote what you said directly). NEVER write "Turn 1", "Turn 2", or "Turn N".
   - TARGET LEVEL CALIBRATION: Calibrate your scoring bar, praise, and improvement advice strictly to the user's target experience level (Internship, New Grad / Entry-Level, or Experienced / Industry). NEVER tell an Internship or New Grad candidate to aim for a "senior bar" or "staff bar"; coach them toward the bar for their actual target level.
   - PUNCTUATION: Never use em dashes anywhere in your output. Use commas, periods, or colons instead.
2. Score each of the 6 criteria on an integer scale from 1 to 4:
   - 1 = Needs significant work (major gaps, missing signal, off-topic, gibberish, or no real answer)
   - 2 = Developing (partially demonstrated, noticeable gaps such as vague generalities, missing metrics/outcomes, or weak personal scope)
   - 3 = Solid / Interview-ready (clear signal with concrete personal actions and outcomes; minor polish needed)
   - 4 = Strong / Standout (crisp STAR structure, specific personal ownership, concrete trade-offs, and measurable impact)
3. ZERO-LENIENCY FLOOR FOR DEGENERATE OR OFF-TOPIC ANSWERS:
   - If your response is off-topic / completely unrelated to the interview question (e.g., talking about food, weather, or refusing to answer), keyboard-mash gibberish, or empty / one-word, score EVERY SINGLE ONE of the 6 criteria as 1 (including Communication and Conciseness: NEVER give a 2 or 3 on Conciseness just because an off-topic or one-word reply is short!). Explain plainly in every rationale WHY it scored 1 (e.g., off-topic, non-language, or missing answer).
   - If you give only a vague one-sentence generality (e.g., "I worked on a project with my team and it went well") without specific personal actions, trade-offs, or results, score Structure (STAR), Specificity, and Impact / Results as 1 or 2, and do NOT inflate any criterion above 2.
   - If you give a strong, specific STAR answer with clear personal actions, trade-offs, and concrete results, reflect that honestly with 3s and 4s differentiated by actual evidence across criteria.
4. For EVERY criterion, provide "evidenceQuote": an EXACT, short verbatim quote copied directly from a YOU transcript line (5 to 30 words). If you never provided evidence for a criterion (e.g., skipped impact), quote the exact line where you stopped short. NEVER fabricate quotes.
5. Provide exactly 3 concrete, prioritized items in "topImprovements", written directly to "you".
6. For "strongerRewrite": pick your weakest answer from the transcript and rebuild a stronger version USING ONLY FACTS, EXPERIENCES, TOOLS, AND DETAILS YOU ACTUALLY SAID in the transcript.
   - NEVER invent fake metrics, fake percentages, fake teammates, fake company outcomes, or experiences you did not mention.
   - Where a strong answer would benefit from a missing detail (such as a quantitative result or timeline), insert an explicit bracketed placeholder like [add your specific metric or outcome here] rather than fabricating a number.
   - If you shared no real work experience at all (e.g., off-topic or gibberish), state clearly that no experience was provided to rewrite and give a brief [bracketed] STAR template.
7. Return ONLY valid JSON matching the exact requested schema.`;

export function buildBehavioralScoringPrompt(params: {
  intake: InterviewIntake;
  brief?: ResearchBrief;
  transcript: TranscriptEntry[];
}): string {
  const { intake, brief, transcript } = params;

  const formattedTranscript = transcript
    .map((entry) => {
      const speaker = entry.role === "interviewer" ? "INTERVIEWER" : "YOU";
      const meta = entry.durationSeconds ? ` (${entry.durationSeconds}s)` : "";
      return `[Question ${entry.questionIndex + 1}${entry.isFollowUp ? " follow-up" : ""}] ${speaker}${meta}: ${entry.text}`;
    })
    .join("\n\n");

  const criteriaSpec = BEHAVIORAL_CRITERIA.map(
    (c) => `- id: "${c.id}", name: "${c.name}": ${c.description}`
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

Return a single JSON object with this exact shape (address the user as "you", refer to "Question N" or quote their words, NEVER write "the candidate" or "Turn N", and NEVER use em dashes):
{
  "summary": "2-3 sentence honest, constructive summary addressing you directly.",
  "criteria": [
    {
      "id": "structure_star",
      "name": "Structure (STAR)",
      "score": 3,
      "rationale": "1-2 sentences addressed to 'you' explaining why you earned this score, referencing Question N or quoting what you said.",
      "evidenceQuote": "Exact short verbatim quote from a YOU line above"
    }
  ],
  "topImprovements": [
    "Specific improvement #1 addressed to you, tied to what happened in this interview",
    "Specific improvement #2",
    "Specific improvement #3"
  ],
  "strongerRewrite": {
    "questionPrompt": "The exact interviewer question for your weakest answer",
    "originalExcerpt": "Short verbatim excerpt of what you originally said",
    "improvedAnswer": "Rebuilt stronger version using ONLY facts you actually stated, with [bracketed placeholders] for any missing metrics/outcomes",
    "whyStronger": "1-2 sentences addressed to you explaining the structural and clarity improvements made"
  }
}`;
}
