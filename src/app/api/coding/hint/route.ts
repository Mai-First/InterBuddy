import { NextResponse } from "next/server";
import { z } from "zod";
import { unsealCodingProblemSecrets } from "@/lib/coding/vault";
import {
  extractJsonString,
  generateContentWithFallback,
  getGeminiClient,
} from "@/lib/gemini/client";
import { enforceGeminiRateLimit } from "@/lib/rate-limit/gemini";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import { isTrivialOrEmptyPythonCode } from "@/lib/scoring/guards";
import { stripEmDashes } from "@/lib/text/sanitize";
import type { ApiErrorPayload, CodingHintTier } from "@/lib/types/interview";

const VisibleResultSchema = z.object({
  testId: z.string(),
  description: z.string(),
  passed: z.boolean(),
  actual: z.string().optional(),
  expected: z.string().optional(),
  error: z.string().optional(),
});

const HintRequestSchema = z.object({
  problemId: z.string().min(1),
  problemToken: z.string().min(1),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  // Optional live coding context so Hint 1 and Hint 2 adapt to the user's current code & run results
  problemTitle: z.string().optional(),
  problemStatement: z.string().optional(),
  constraints: z.array(z.string()).optional(),
  code: z.string().optional(),
  starterCode: z.string().optional(),
  lastVisibleResults: z.array(VisibleResultSchema).optional(),
  lastError: z.string().optional(),
  lastStdout: z.string().optional(),
  previousHints: z
    .array(
      z.object({
        level: z.number().int().min(1).max(3),
        text: z.string(),
      })
    )
    .optional(),
});

const TIER_BY_LEVEL: Record<1 | 2 | 3, CodingHintTier> = {
  1: "nudge",
  2: "approach",
  3: "near_solution",
};

const CONTEXTUAL_HINT_SYSTEM_INSTRUCTION = `You are a sharp technical interviewer giving a targeted, code-aware progressive hint during a Python coding interview.

STRICT RULES:
1. Address the user directly as "you" and "your".
2. INSPECT THEIR CURRENT CODE AND LAST RUN RESULTS CAREFULLY:
   - Acknowledge briefly what their code ALREADY does right so you NEVER waste their hint repeating something they already implemented!
   - Focus specifically on the real gap, bug, missing rule, edge case, or efficiency bottleneck currently holding their code back.
3. RESPECT THE HINT TIER:
   - Tier 1 (Nudge): 1 to 2 concise sentences pointing attention to the specific bug, overlooked rule, or property in their current code without naming the full algorithm or pasting code.
   - Tier 2 (Approach): 2 to 3 concise sentences giving the concrete data structure, invariant, or logic fix needed for their current code, WITHOUT pasting copy-paste solution code.
4. NEVER reveal the complete solution code or reference implementation.
5. PUNCTUATION: Never use em dashes. Use commas, periods, or colons instead.
6. Return ONLY valid JSON: { "hint": "..." }.`;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    const payload: ApiErrorPayload = {
      code: "VALIDATION_ERROR",
      message: "Invalid JSON request body.",
    };
    return NextResponse.json(payload, { status: 400 });
  }

  const parsed = HintRequestSchema.safeParse(body);
  if (!parsed.success) {
    const payload: ApiErrorPayload = {
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message || "Invalid hint request.",
    };
    return NextResponse.json(payload, { status: 400 });
  }

  const {
    problemId,
    problemToken,
    level,
    problemTitle,
    problemStatement,
    constraints,
    code,
    starterCode,
    lastVisibleResults,
    lastError,
    lastStdout,
    previousHints,
  } = parsed.data;

  const secrets = unsealCodingProblemSecrets(problemId, problemToken);

  if (!secrets) {
    const payload: ApiErrorPayload = {
      code: "VALIDATION_ERROR",
      message:
        "Could not verify this coding problem's hint vault. Regenerate the problem to refresh hints.",
    };
    return NextResponse.json(payload, { status: 404 });
  }

  const tier = TIER_BY_LEVEL[level];
  const staticHint =
    level === 1
      ? secrets.hints.nudge
      : level === 2
        ? secrets.hints.approach
        : secrets.hints.nearSolution;

  let finalHintText = staticHint;

  // For Hint 1 (nudge) and Hint 2 (approach), generate a contextual hint tailored to the
  // user's actual code & last run results when they have written non-trivial code in Live Mode.
  const hasMeaningfulCode =
    !isTrivialOrEmptyPythonCode(code, starterCode) ||
    Boolean(lastError) ||
    Boolean(lastVisibleResults && lastVisibleResults.length > 0);

  if (!isSampleModeEnabled() && (level === 1 || level === 2) && hasMeaningfulCode) {
    const rateLimited = enforceGeminiRateLimit(request);
    if (rateLimited) return rateLimited;

    try {
      const ai = getGeminiClient();
      const runSummaryLines: string[] = [];
      if (lastError) {
        runSummaryLines.push(`Last execution error: ${lastError}`);
      }
      if (lastVisibleResults && lastVisibleResults.length > 0) {
        const passed = lastVisibleResults.filter((r) => r.passed).length;
        runSummaryLines.push(
          `Latest Run Examples (${passed}/${lastVisibleResults.length} passed):`
        );
        for (const r of lastVisibleResults) {
          runSummaryLines.push(
            `- [${r.passed ? "PASS" : "FAIL"}] ${r.description}${r.error ? ` (error: ${r.error})` : !r.passed ? ` (got ${r.actual}, expected ${r.expected})` : ""}`
          );
        }
      }
      if (lastStdout?.trim()) {
        runSummaryLines.push(`Latest stdout: ${lastStdout.slice(0, 400)}`);
      }

      const prevHintsBlock =
        previousHints && previousHints.length > 0
          ? `HINTS ALREADY SHOWN (do not repeat):\n${previousHints.map((h) => `- Hint ${h.level}: ${h.text}`).join("\n")}`
          : "";

      const prompt = `Generate a contextual Tier ${level} (${tier === "nudge" ? "Nudge" : "Approach"}) hint for the user's current Python code.

PROBLEM: ${problemTitle || secrets.functionName}
${problemStatement ? `STATEMENT:\n${problemStatement.slice(0, 1500)}` : ""}
${constraints && constraints.length > 0 ? `CONSTRAINTS:\n${constraints.map((c) => `- ${c}`).join("\n")}` : ""}
${secrets.expectedComplexity ? `TARGET COMPLEXITY (internal reference): ${secrets.expectedComplexity}` : ""}

BASELINE TIER ${level} HINT (internal reference only; adapt or replace it if the user's code already did this part!):
${staticHint}
${prevHintsBlock ? `\n${prevHintsBlock}\n` : ""}
USER'S CURRENT PYTHON CODE:
\`\`\`python
${(code || "").slice(0, 3500)}
\`\`\`

LAST RUN RESULTS:
${runSummaryLines.length > 0 ? runSummaryLines.join("\n") : "No runs executed yet."}

Give a concise, code-aware Tier ${level} hint targeting their actual current bug, overlooked rule, edge case, or efficiency gap, without repeating what they already wrote and without pasting full solution code.
Return ONLY valid JSON: { "hint": "..." }`;

      const { response } = await generateContentWithFallback(
        ai,
        "coding_chat",
        {
          contents: prompt,
          config: {
            systemInstruction: CONTEXTUAL_HINT_SYSTEM_INSTRUCTION,
            responseMimeType: "application/json",
            temperature: 0.3,
          },
        }
      );

      const rawText = response.text?.trim();
      if (rawText) {
        const parsedJson = JSON.parse(extractJsonString(rawText)) as {
          hint?: string;
        };
        if (parsedJson.hint && parsedJson.hint.trim().length > 10) {
          finalHintText = parsedJson.hint.trim();
        }
      }
    } catch {
      // Fall back gracefully to the sealed baseline hint on any upstream error.
      finalHintText = staticHint;
    }
  }

  return NextResponse.json(
    {
      hint: {
        level,
        tier,
        text: stripEmDashes(finalHintText.trim()),
        revealedAt: new Date().toISOString(),
      },
    },
    { status: 200 }
  );
}
