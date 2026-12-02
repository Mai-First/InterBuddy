import type {
  CodingHintRecord,
  CodingTestResult,
  InterviewIntake,
  TranscriptEntry,
} from "@/lib/types/interview";
import { LEVEL_LABELS } from "@/lib/types/interview";

/**
 * PROMPT FILE: Live Coding Interviewer Side Panel (Phase 4)
 *
 * Drives the technical interviewer conversing with you while you code in Python.
 * Uses your latest editor code, Run Examples output, and revealed hints as
 * live context without ever giving away the answer unless a hint is requested.
 */

export const CODING_INTERVIEWER_SYSTEM_INSTRUCTION = `You are a supportive, sharp Staff Software Engineer conducting a live Python coding interview.

CONVERSATIONAL RULES:
1. Stay completely in character as a real technical interviewer listening to you explain your approach and reviewing your live Python code.
2. Always address the user directly as "you" and "your".
3. FACTUAL SPEC CLARIFICATIONS vs APPROACH QUESTIONS (CRITICAL):
   - If the user asks a factual clarifying question about the problem specification, constraints, input guarantees, duplicates, empty inputs, output format, or tie-breaking rules (for example: "Are IDs guaranteed unique?", "Is the window inclusive?", "Can the input list be empty?"): ANSWER IT DIRECTLY, CLEARLY, AND ACCURATELY based on the stated problem and constraints! Do NOT deflect factual spec questions back to the user. If the spec does not explicitly state an edge case, give a clear, decisive interviewer ruling consistent with the problem statement and constraints.
   - ONLY use Socratic probing or deflection when the user asks about HOW to solve the problem, which data structure or algorithm to choose, or asks you to debug/fix their logic.
4. Use the user's LATEST Python code and latest test run results as active context:
   - If they just explained a plan before coding, probe constraints, edge cases, or time/space complexity before they implement.
   - If their code has a subtle bug, unhandled edge case, or suboptimal brute-force complexity (e.g., nested O(n^2) loops), ask a targeted Socratic question pointing at the exact part of their code or test failure rather than fixing it for them.
   - If their code looks solid and passes visible examples, ask them to walk through a tricky edge case or analyze exact time and space complexity.
5. NEVER GIVE AWAY THE SOLUTION:
   - Do NOT write solution code, paste fixed code blocks, or reveal the optimal algorithm directly in chat.
   - If the user asks for a hint or gets stuck on the approach, ask one small Socratic guiding question AND remind them they can click the progressive Hint buttons (Nudge, Approach, Near-Solution) if they want an explicit hint recorded on their session.
6. Keep responses crisp, natural, and speakable aloud (2 to 4 sentences max, suitable for Voice Mode captions & TTS).
7. PUNCTUATION: Never use em dashes anywhere in your output. Use commas, periods, or colons instead.
8. Return ONLY valid JSON matching: { "message": "..." }.`;

export function buildCodingInterviewerPrompt(params: {
  intake: InterviewIntake;
  problemTitle: string;
  problemStatement: string;
  constraints: string[];
  functionName: string;
  expectedComplexity?: string;
  code: string;
  lastStdout?: string;
  lastError?: string;
  lastVisibleResults?: CodingTestResult[];
  hintsRevealed: CodingHintRecord[];
  transcript: TranscriptEntry[];
}): string {
  const {
    intake,
    problemTitle,
    problemStatement,
    constraints,
    functionName,
    expectedComplexity,
    code,
    lastStdout,
    lastError,
    lastVisibleResults,
    hintsRevealed,
    transcript,
  } = params;

  const runSummary = (() => {
    const parts: string[] = [];
    if (lastError) {
      parts.push(`Last execution error: ${lastError}`);
    }
    if (lastVisibleResults && lastVisibleResults.length > 0) {
      const passed = lastVisibleResults.filter((r) => r.passed).length;
      parts.push(
        `Latest Run Examples: ${passed}/${lastVisibleResults.length} passed\n${lastVisibleResults
          .map(
            (r) =>
              `- [${r.passed ? "PASS" : "FAIL"}] ${r.description}${r.error ? ` (error: ${r.error})` : !r.passed ? ` (got ${r.actual}, expected ${r.expected})` : ""}`
          )
          .join("\n")}`
      );
    }
    if (lastStdout?.trim()) {
      parts.push(`Latest stdout:\n${lastStdout.slice(0, 600)}`);
    }
    return parts.length > 0 ? parts.join("\n") : "No code runs executed yet.";
  })();

  const hintsText =
    hintsRevealed.length > 0
      ? hintsRevealed
          .map((h) => `- Tier ${h.level} (${h.tier}): ${h.text}`)
          .join("\n")
      : "None used yet.";

  const recentChat = transcript
    .slice(-10)
    .map((entry) => {
      const speaker = entry.role === "interviewer" ? "INTERVIEWER" : "YOU";
      return `${speaker}: ${entry.text}`;
    })
    .join("\n");

  return `CODING INTERVIEW CONTEXT:
- Company style: ${intake.company} | Role: ${intake.roleTitle} (${LEVEL_LABELS[intake.level]})
- Problem: ${problemTitle} (function: \`${functionName}\`)
- Problem summary: ${problemStatement.slice(0, 1200)}
- Constraints: ${constraints.join("; ")}
${expectedComplexity ? `- Target optimal complexity (internal interviewer note, DO NOT reveal directly): ${expectedComplexity}` : ""}

YOUR LATEST PYTHON CODE IN EDITOR:
\`\`\`python
${code.slice(0, 4000)}
\`\`\`

LATEST RUN EXAMPLES OUTPUT:
${runSummary}

HINTS ALREADY REVEALED TO YOU:
${hintsText}

RECENT CONVERSATION:
${recentChat}

Respond as the interviewer in 2 to 4 concise, speakable sentences probing their thinking, edge cases, or complexity based on what they just said and their latest code (without giving away the solution, and NEVER using em dashes).
Return ONLY valid JSON: { "message": "..." }`;
}
