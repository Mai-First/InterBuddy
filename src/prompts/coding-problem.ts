import type { InterviewIntake, ResearchBrief } from "@/lib/types/interview";
import { LEVEL_LABELS } from "@/lib/types/interview";

/**
 * PROMPT FILE: Original Python Coding Problem Generation (Phase 4)
 *
 * Generates a 100% original, level-calibrated Python coding problem with
 * visible examples, thorough hidden tests, 3 tiered hints, and a reference
 * solution that is verified in Pyodide on the server before reaching the user.
 */

export const CODING_PROBLEM_SYSTEM_INSTRUCTION = `You are a Staff Software Engineer designing an original, high-signal live Python coding interview problem.

STRICT ORIGINALITY, CLARITY & VERIFICATION RULES:
1. ORIGINALITY (CRITICAL): Invent a fresh, original algorithmic or practical systems-flavored coding problem inspired by the company's engineering domain and the role level. NEVER copy, rename, or thinly disguise classic LeetCode, HackerRank, or Codeforces problems (never generate Two Sum, Valid Parentheses, Merge Intervals, LRU Cache, Number of Islands, Climbing Stairs, or similar textbook clones).
2. CALIBRATION & TIME SCOPE BY LEVEL (CRITICAL):
   - Internship ("intern"): "easy" or approachable "medium" solvable cleanly in 20 to 30 minutes (~20 to 40 lines of Python). Keep the spec concise: 1 core rule plus at most 1 simple edge condition.
   - New Grad / Entry-Level ("new_grad"): focused "medium" solvable cleanly in 30 to 40 minutes (~25 to 55 lines of Python). Keep the spec tight and crisp: 1 core algorithmic rule plus at most 2 clear sub-rules. Do NOT stack 4 to 5 separate business rules plus extra bonus/penalty rules into a bloated specification.
   - Experienced / Industry ("experienced"): challenging "medium" or "hard" solvable in 35 to 45 minutes (clean algorithmic optimization or stateful stream/graph logic with at most 3 constraints).
3. PURE PYTHON 3 & DETERMINISTIC I/O:
   - Implement a single top-level function \`def <functionName>(...):\` using ONLY the Python 3 standard library.
   - Every test case's \`args\` MUST be a JSON array of positional arguments passed as \`functionName(*args)\`, and \`expected\` MUST be a deterministic JSON-serializable value (int, bool, str, list, dict, or null).
   - Avoid floating-point precision ambiguity (prefer integers or explicitly rounded values) and specify deterministic tie-breaking / output ordering clearly in the statement whenever multiple valid orders could exist.
4. THOROUGH TEST COVERAGE & STRICT SPEC CONSISTENCY:
   - Provide 2 to 3 \`visibleTests\` matching the exact examples shown in the problem statement.
   - Provide 5 to 6 \`hiddenTests\` covering: empty or minimum-size inputs, duplicates/ties (ONLY if allowed by your stated constraints), boundary values, and 1 larger multi-case test (15 to 35 items; keep every JSON test input compact so the response stays concise and fast!).
   - STRICT SPEC CONSISTENCY: EVERY single visible test and hidden test MUST obey EVERY constraint and guarantee stated in \`statement\` and \`constraints\`. For example, if the statement says IDs are unique, no hidden test may contain duplicate IDs; if constraints say values are positive integers, no hidden test may pass zero or negative numbers.
   - Your \`referenceSolution\` MUST pass 100% of \`visibleTests\` AND 100% of \`hiddenTests\` on the first try! Double-check every single test's \`expected\` value by tracing your exact \`referenceSolution\` logic carefully.
5. TIERED PROGRESSIVE HINTS (EXACTLY 3):
   - Tier 1 ("nudge"): A short conceptual observation or question pointing attention to the right property without naming the algorithm or data structure.
   - Tier 2 ("approach"): Names the concrete data structure or algorithmic strategy and explains why it improves on a naive brute-force scan.
   - Tier 3 ("near_solution"): Walks through the exact step-by-step algorithm, invariants, and edge cases cleanly without pasting the full copy-paste code.
6. PUNCTUATION & VOICE:
   - Address the candidate as "you" where appropriate.
   - NEVER use em dashes anywhere in your JSON strings. Use commas, periods, or colons instead.
7. Return ONLY valid JSON matching the exact requested schema.`;

export interface ProblemGenerationFailureFeedback {
  attempt: number;
  summary: string;
  failedTests: Array<{
    id: string;
    description: string;
    expected: string;
    actual?: string;
    error?: string;
  }>;
}

export function buildCodingProblemPrompt(params: {
  intake: InterviewIntake;
  brief?: ResearchBrief;
  previousFailure?: ProblemGenerationFailureFeedback;
}): string {
  const { intake, brief, previousFailure } = params;

  const briefSignals =
    brief &&
    (brief.commonQuestionTypes.length > 0 || brief.whatInterviewersValue.length > 0)
      ? [
          brief.commonQuestionTypes.length > 0
            ? `Publicly reported question themes:\n${brief.commonQuestionTypes.map((c) => `- ${c.claim}`).join("\n")}`
            : "",
          brief.whatInterviewersValue.length > 0
            ? `Publicly reported evaluation signals:\n${brief.whatInterviewersValue.map((c) => `- ${c.claim}`).join("\n")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n")
      : "";

  const extras = [
    intake.focusAreas ? `Focus areas requested by you: ${intake.focusAreas}` : "",
    intake.nervousAbout ? `Concerns flagged by you: ${intake.nervousAbout}` : "",
    intake.jobDescription
      ? `Job description excerpt:\n${intake.jobDescription.slice(0, 1400)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const retryNotice = previousFailure
    ? `\nPREVIOUS ATTEMPT FAILED SERVER-SIDE PYODIDE VERIFICATION (Attempt ${previousFailure.attempt}):
${previousFailure.summary}
Failed test details:
${previousFailure.failedTests
  .map(
    (f) =>
      `- ${f.id} (${f.description}): expected=${f.expected}, actual=${f.actual ?? "(none)"}${f.error ? `, error=${f.error}` : ""}`
  )
  .join("\n")}
Generate a clean, bug-free problem and verify mathematically that your referenceSolution returns the exact expected output for EVERY visible and hidden test.\n`
    : "";

  return `Design ONE original Python coding interview problem for:
- Company domain inspiration: ${intake.company} (frame as a realistic engineering scenario, never claim it is an actual leaked ${intake.company} question)
- Role: ${intake.roleTitle}
- Level: ${LEVEL_LABELS[intake.level]}
${briefSignals ? `\n${briefSignals}\n` : ""}${extras ? `\n${extras}\n` : ""}${retryNotice}
Return a single JSON object with this exact shape (NEVER use em dashes):
{
  "title": "Concise, original problem title (e.g., Adaptive Rate Window Merger)",
  "difficulty": "easy" | "medium" | "hard",
  "statement": "Clear multi-paragraph problem description explaining the scenario, exact input format, exact output format, and tie-breaking rules.",
  "constraints": [
    "1 <= len(items) <= 10^5",
    "All timestamps are non-negative integers"
  ],
  "examples": [
    {
      "input": "items = [...], limit = 3",
      "output": "[...]",
      "explanation": "Brief walkthrough showing why this output is produced."
    }
  ],
  "functionName": "snake_case_function_name",
  "starterCode": "def snake_case_function_name(arg1: list[int], arg2: int) -> int:\\n    \\\"\\\"\\\"Brief docstring summarizing parameters and return value.\\\"\\\"\\\"\\n    # Write your solution here\\n    pass\\n",
  "visibleTests": [
    {
      "id": "v1",
      "description": "Example 1: basic case",
      "args": [[1, 2, 3], 2],
      "expected": 4
    }
  ],
  "hiddenTests": [
    {
      "id": "h1",
      "description": "Empty or minimal input edge case",
      "args": [[], 1],
      "expected": 0
    }
  ],
  "progressiveHints": {
    "nudge": "Tier 1 gentle conceptual nudge without naming the algorithm.",
    "approach": "Tier 2 concrete data structure / algorithmic strategy and complexity intuition.",
    "nearSolution": "Tier 3 detailed step-by-step algorithm blueprint and edge-case checklist without full copy-paste code."
  },
  "expectedComplexity": "Time O(n log n), Space O(n)",
  "referenceSolution": "def snake_case_function_name(arg1: list[int], arg2: int) -> int:\\n    # Complete, optimal Python 3 implementation passing all visible and hidden tests\\n    ..."
}`;
}
