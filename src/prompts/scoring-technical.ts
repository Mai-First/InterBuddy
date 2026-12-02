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
1. VOICE, LEVEL CALIBRATION & REFERENCES (CRITICAL):
   - Always address the user directly in second person ("you", "your") across summary, every criterion rationale, topImprovements, and strongerRewrite.whyStronger. NEVER write "the candidate" or refer to the user in third person.
   - SESSION-TYPE REFERENCES (CRITICAL):
     * In a Live Coding session (single coding problem with submitted code), refer to "the problem", "your solution", "your code", or "this session" (or quote what you said or wrote directly). NEVER write "Question 1", "Question N", or "Turn N" in a Live Coding session.
     * In a multi-question conversational technical interview (no coding problem/editor), refer to "Question 1", "Question 2", etc. (or quote what you said directly). NEVER write "Turn 1", "Turn 2", or "Turn N".
   - TARGET LEVEL CALIBRATION: Calibrate your scoring bar, praise, and improvement advice strictly to the user's target experience level (Internship, New Grad / Entry-Level, or Experienced / Industry). NEVER tell an Internship or New Grad candidate to push toward a "senior bar" or "staff bar"; coach them specifically for a strong Internship or New Grad bar when that is their target level.
   - PUNCTUATION: Never use em dashes anywhere in your output. Use commas, periods, or colons instead.
2. Score each of the 6 criteria on an integer scale from 1 to 4:
   - 1 = Needs significant work (major gaps, off-topic, gibberish, or missing solution)
   - 2 = Developing (partially demonstrated, noticeable gaps)
   - 3 = Solid / Interview-ready (clear signal with minor polish needed)
   - 4 = Strong / Standout (thorough, accurate, optimal, well-communicated)
3. ZERO-LENIENCY FLOOR FOR DEGENERATE OR OFF-TOPIC ANSWERS:
   - If your response is off-topic / unrelated to the technical prompt, keyboard-mash gibberish, or empty / one-word (with no meaningful code), score EVERY SINGLE ONE of the 6 criteria as 1 and explain plainly why in each rationale.
4. For EVERY criterion, provide "evidenceQuote": an EXACT short verbatim quote copied directly from a YOU transcript line OR your submitted Python code. NEVER fabricate quotes or claim you wrote code or explanations that are absent.
5. HINT USAGE CALIBRATION (MUST VISIBLY AFFECT SCORE):
   - 0 hints used: no penalty.
   - 1 hint used (Tier 1 nudge): note it transparently; Approach can still reach 3 (or 4 only if execution and complexity analysis are otherwise spotless).
   - 2 hints used (Tier 1 + Tier 2 approach): cap Approach at 2 and Problem Clarification at most 3, explicitly noting that the core strategy required interviewer hints.
   - 3 hints used (all 3 tiers including near-solution): cap Approach at 1 or 2 and Problem Clarification at 2, explicitly explaining that independent problem solving was limited because you revealed up to the near-solution blueprint.
6. HIDDEN TEST & COMPLEXITY CALIBRATION:
   - Factor exact hidden test pass/fail counts directly into Correctness:
     * 0% hidden tests passed (or syntax/runtime crash / timeout): Correctness MUST be 1.
     * Partial hidden tests passed (< 70%): Correctness MUST be 1 or 2.
     * All hidden tests passed with an inefficient brute-force approach (worse than the target optimal complexity): Correctness can be 3 or 4, while Approach and Complexity Analysis MUST reflect the suboptimal scaling (typically 2 to 3, never 4 on both).
     * All hidden tests passed with an optimal, clean solution and clear complexity reasoning: reflect honestly with 3s and 4s.
7. Provide exactly 3 concrete, prioritized items in "topImprovements", written directly to "you".
8. For "strongerRewrite": pick your weakest explanation or technical answer from the transcript (or your submitted code's weakest part if no chat occurred) and rebuild a clearer, stronger version USING ONLY TECHNICAL IDEAS, CODE, AND EXPERIENCES YOU ACTUALLY MENTIONED.
   - NEVER invent past projects, benchmarks, or complexity proofs you did not bring up unless framed explicitly with [insert your complexity / edge-case check here].
9. Return ONLY valid JSON matching the exact requested schema.`;

export function buildTechnicalScoringPrompt(params: {
  intake: InterviewIntake;
  brief?: ResearchBrief;
  transcript: TranscriptEntry[];
  code?: string;
  problemTitle?: string;
  problemStatement?: string;
  expectedComplexity?: string;
  hintsRevealed?: Array<{ level: number; tier?: string; text: string }>;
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
    expectedComplexity,
    hintsRevealed,
    visibleResults,
    hiddenResults,
  } = params;

  const isCodingSession = Boolean(
    problemTitle || problemStatement || code !== undefined
  );

  const formattedTranscript =
    transcript.length > 0
      ? transcript
          .map((entry) => {
            const speaker = entry.role === "interviewer" ? "INTERVIEWER" : "YOU";
            const meta = entry.durationSeconds
              ? ` (${entry.durationSeconds}s)`
              : "";
            const prefix = isCodingSession
              ? "[Coding Discussion]"
              : `[Question ${entry.questionIndex + 1}${entry.isFollowUp ? " follow-up" : ""}]`;
            return `${prefix} ${speaker}${meta}: ${entry.text}`;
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
    if (expectedComplexity) {
      codingSection.push(`TARGET OPTIMAL COMPLEXITY: ${expectedComplexity}`);
    }
  }
  if (code !== undefined) {
    codingSection.push(`YOUR SUBMITTED PYTHON CODE:\n\`\`\`python\n${code}\n\`\`\``);
  }
  if (hintsRevealed && hintsRevealed.length > 0) {
    codingSection.push(
      `HINTS RECORDED (${hintsRevealed.length} of 3 used, MUST visibly affect Approach and Problem Clarification scores):\n${hintsRevealed.map((h) => `- Hint ${h.level}${h.tier ? ` (${h.tier})` : ""}: ${h.text}`).join("\n")}`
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

  const referenceRule = isCodingSession
    ? `refer to "the problem", "your solution", "your code", or "this session" (NEVER write "Question 1", "Question N", "the candidate", or "Turn N")`
    : `refer to "Question N" or quote their words (NEVER write "the candidate" or "Turn N")`;

  const rationaleExample = isCodingSession
    ? `1-2 sentences addressed to 'you' explaining why you earned this score, referring to 'the problem', 'your code', or 'this session' (never 'Question 1').`
    : `1-2 sentences addressed to 'you' explaining why you earned this score, referencing Question N or quoting what you said.`;

  return `Score this ${isCodingSession ? "live coding" : "technical"} mock interview for:
- Company: ${intake.company}
- Role: ${intake.roleTitle} (${LEVEL_LABELS[intake.level]})
- Round: ${ROUND_LABELS[intake.round]}
${briefValues ? `\n${briefValues}\n` : ""}
RUBRIC CRITERIA (return ALL 6 in this exact order):
${criteriaSpec}

${codingSection.length > 0 ? `${codingSection.join("\n\n")}\n\n` : ""}INTERVIEW TRANSCRIPT:
${formattedTranscript}

Return a single JSON object with this exact shape (address the user as "you", ${referenceRule}, and NEVER use em dashes):
{
  "summary": "2-3 sentence honest, constructive technical evaluation summary addressing you directly.",
  "criteria": [
    {
      "id": "problem_clarification",
      "name": "Problem Clarification",
      "score": 3,
      "rationale": "${rationaleExample}",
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
