import type {
  CodingTestResult,
  InterviewIntake,
  ResearchBrief,
  TranscriptEntry,
} from "@/lib/types/interview";
import { LEVEL_LABELS, ROUND_LABELS } from "@/lib/types/interview";

/**
 * PROMPT FILE: Technical Rubric Scoring & Feedback (Phases 2 & 4)
 *
 * Evaluates technical mock interviews (both conversational technical rounds and
 * live Python coding rounds) across 6 rubric criteria (1–4) with verbatim
 * quotes from the candidate's transcript or code.
 */

export const TECHNICAL_CRITERIA = [
  {
    id: "problem_clarification",
    name: "Problem Clarification",
    description:
      "Identifying constraints, edge cases, input/output expectations, and asking clarifying questions before jumping in.",
  },
  {
    id: "approach",
    name: "Approach",
    description:
      "Sound algorithmic/architectural reasoning, comparing trade-offs, and arriving at an appropriate strategy (weighing hints used).",
  },
  {
    id: "correctness",
    name: "Correctness",
    description:
      "Logical accuracy, edge-case handling, verification via dry runs/tests, and hidden test performance if coding.",
  },
  {
    id: "complexity_analysis",
    name: "Complexity Analysis",
    description:
      "Accurate time and space complexity reasoning and awareness of scaling bottlenecks.",
  },
  {
    id: "code_quality",
    name: "Code Quality",
    description:
      "Readability, clean naming, decomposition, idiomatic structure (or clear technical precision in non-coding technical discussions).",
  },
  {
    id: "communication_while_coding",
    name: "Communication While Coding",
    description:
      "Explaining thought process clearly, responding constructively to interviewer probes, and keeping the interviewer aligned.",
  },
] as const;

export const SCORING_TECHNICAL_SYSTEM_INSTRUCTION = `You are a rigorous, fair Staff Engineer giving direct feedback to the person who just completed a technical mock interview.

STRICT VOICE, EVIDENCE, CALIBRATION & ANTI-HALLUCINATION RULES:
1. VOICE & REFERENCES (CRITICAL):
   - Always address the user directly in second person ("you", "your") across summary, every criterion rationale, topImprovements, and strongerRewrite.whyStronger. NEVER write "the candidate" or refer to the user in third person.
   - When referring to moments in the interview, refer to "Question 1", "Question 2", etc. (or quote what you said or wrote directly). NEVER write "Turn 1", "Turn 2", or "Turn N".
   - PUNCTUATION: Never use em dashes anywhere in your output. Use commas, periods, or colons instead.
2. Score each of the 6 criteria on an integer scale from 1 to 4:
   - 1 = Needs significant work (major gaps, off-topic, gibberish, or missing solution)
   - 2 = Developing (partially demonstrated, noticeable gaps)
   - 3 = Solid / Interview-ready (clear signal with minor polish needed)
   - 4 = Strong / Standout (thorough, accurate, optimal, well-communicated)
3. ZERO-LENIENCY FLOOR FOR DEGENERATE OR OFF-TOPIC ANSWERS:
   - If your response is off-topic / unrelated to the technical prompt, keyboard-mash gibberish, or empty / one-word (with no meaningful code), score EVERY SINGLE ONE of the 6 criteria as 1 and explain plainly why in each rationale.
4. For EVERY criterion, provide "evidenceQuote": an EXACT short verbatim quote copied directly from a YOU transcript line OR your submitted Python code. NEVER fabricate quotes or claim you wrote code or explanations that are absent.
5. If hints were used in Coding Mode, explicitly account for them in the Approach / Problem Clarification rationale (e.g., reaching a solution only after multiple hints caps Approach below a 4).
6. If hidden test results are provided, factor exact pass/fail counts accurately into Correctness.
7. Provide exactly 3 concrete, prioritized items in "topImprovements", written directly to "you".
8. For "strongerRewrite": pick your weakest explanation or technical answer from the transcript and rebuild a clearer, stronger version USING ONLY TECHNICAL IDEAS, CODE, AND EXPERIENCES YOU ACTUALLY MENTIONED.
   - NEVER invent past projects, benchmarks, or complexity proofs you did not bring up unless framed explicitly with [insert your complexity / edge-case check here].
9. Return ONLY valid JSON matching the exact requested schema.`;

export function buildTechnicalScoringPrompt(params: {
  intake: InterviewIntake;
  brief?: ResearchBrief;
  transcript: TranscriptEntry[];
  code?: string;
  problemTitle?: string;
  problemStatement?: string;
  hintsRevealed?: Array<{ level: number; text: string }>;
  visibleResults?: CodingTestResult[];
  hiddenResults?: CodingTestResult[];
}): string {
  const {
    intake,
    brief,
    transcript,
    code,
    problemTitle,
    problemStatement,
    hintsRevealed,
    visibleResults,
    hiddenResults,
  } = params;

  const formattedTranscript =
    transcript.length > 0
      ? transcript
          .map((entry) => {
            const speaker = entry.role === "interviewer" ? "INTERVIEWER" : "YOU";
            const meta = entry.durationSeconds
              ? ` (${entry.durationSeconds}s)`
              : "";
            return `[Question ${entry.questionIndex + 1}${entry.isFollowUp ? " follow-up" : ""}] ${speaker}${meta}: ${entry.text}`;
          })
          .join("\n\n")
      : "(No conversational transcript recorded. Evaluate based on code and tests, and note the lack of verbal/written explanation under Communication While Coding.)";

  const criteriaSpec = TECHNICAL_CRITERIA.map(
    (c) => `- id: "${c.id}", name: "${c.name}": ${c.description}`
  ).join("\n");

  const codingSection: string[] = [];
  if (problemTitle) {
    codingSection.push(`CODING PROBLEM: ${problemTitle}`);
    if (problemStatement) {
      codingSection.push(problemStatement.slice(0, 1500));
    }
  }
  if (code !== undefined) {
    codingSection.push(`YOUR SUBMITTED PYTHON CODE:\n\`\`\`python\n${code}\n\`\`\``);
  }
  if (hintsRevealed && hintsRevealed.length > 0) {
    codingSection.push(
      `HINTS RECORDED (${hintsRevealed.length} used, MUST factor into score):\n${hintsRevealed.map((h) => `- Hint ${h.level}: ${h.text}`).join("\n")}`
    );
  } else if (code !== undefined) {
    codingSection.push("HINTS RECORDED: 0 hints used.");
  }
  if (visibleResults && visibleResults.length > 0) {
    const passed = visibleResults.filter((r) => r.passed).length;
    codingSection.push(
      `VISIBLE EXAMPLES PASSED: ${passed}/${visibleResults.length}`
    );
  }
  if (hiddenResults && hiddenResults.length > 0) {
    const passed = hiddenResults.filter((r) => r.passed).length;
    codingSection.push(
      `HIDDEN TEST CASES PASSED: ${passed}/${hiddenResults.length}\n${hiddenResults
        .map(
          (r) =>
            `- [${r.passed ? "PASS" : "FAIL"}] ${r.description}${r.error ? ` (error: ${r.error})` : !r.passed ? ` (got ${r.actual}, expected ${r.expected})` : ""}`
        )
        .join("\n")}`
    );
  }

  const briefValues =
    brief && brief.whatInterviewersValue.length > 0
      ? `Publicly reported technical evaluation signals for ${intake.company}:\n${brief.whatInterviewersValue.map((c) => `- ${c.claim}`).join("\n")}`
      : "";

  return `Score this technical mock interview for:
- Company: ${intake.company}
- Role: ${intake.roleTitle} (${LEVEL_LABELS[intake.level]})
- Round: ${ROUND_LABELS[intake.round]}
${briefValues ? `\n${briefValues}\n` : ""}
RUBRIC CRITERIA (return ALL 6 in this exact order):
${criteriaSpec}

${codingSection.length > 0 ? `${codingSection.join("\n\n")}\n\n` : ""}INTERVIEW TRANSCRIPT:
${formattedTranscript}

Return a single JSON object with this exact shape (address the user as "you", refer to "Question N" or quote their words, NEVER write "the candidate" or "Turn N", and NEVER use em dashes):
{
  "summary": "2-3 sentence honest, constructive technical evaluation summary addressing you directly.",
  "criteria": [
    {
      "id": "problem_clarification",
      "name": "Problem Clarification",
      "score": 3,
      "rationale": "1-2 sentences addressed to 'you' explaining why you earned this score, referencing Question N or quoting what you said.",
      "evidenceQuote": "Exact short verbatim quote from a YOU line or submitted code above"
    }
  ],
  "topImprovements": [
    "Specific technical improvement #1 addressed to you",
    "Specific technical improvement #2",
    "Specific technical improvement #3"
  ],
  "strongerRewrite": {
    "questionPrompt": "The interviewer question or technical explanation prompt being improved",
    "originalExcerpt": "Short verbatim excerpt of what you said or wrote",
    "improvedAnswer": "Rebuilt stronger explanation strictly using ONLY details and code you actually provided, with [bracketed prompts] where key analysis was omitted",
    "whyStronger": "1-2 sentences addressed to you explaining why this version communicates stronger technical signal"
  }
}`;
}
