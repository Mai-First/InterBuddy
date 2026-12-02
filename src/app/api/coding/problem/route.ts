import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  assertServerPyodideFilesPresent,
  PyodideRuntimeError,
  verifyReferenceSolutionInPyodide,
} from "@/lib/coding/server-pyodide";
import { sealCodingProblemSecrets } from "@/lib/coding/vault";
import {
  extractJsonString,
  GeminiServiceError,
  generateContentWithFallback,
  getGeminiClient,
  mapGeminiError,
} from "@/lib/gemini/client";
import { enforceGeminiRateLimit } from "@/lib/rate-limit/gemini";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import { sanitizeAiOutput } from "@/lib/text/sanitize";
import {
  CodingTestCaseSchema,
  IntakeSchema,
  ResearchBriefSchema,
  type ApiErrorPayload,
  type CodingProblem,
} from "@/lib/types/interview";
import {
  buildCodingProblemPrompt,
  CODING_PROBLEM_SYSTEM_INSTRUCTION,
  type ProblemGenerationFailureFeedback,
} from "@/prompts/coding-problem";

const CodingProblemRequestSchema = z.object({
  intake: IntakeSchema,
  brief: ResearchBriefSchema.optional(),
});

const RawGeneratedProblemSchema = z.object({
  title: z.string().min(1),
  difficulty: z.enum(["easy", "medium", "hard"]),
  statement: z.string().min(1),
  constraints: z.array(z.string().min(1)).min(1),
  examples: z
    .array(
      z.object({
        input: z.string().min(1),
        output: z.string().min(1),
        explanation: z.string().optional(),
      })
    )
    .min(2),
  functionName: z
    .string()
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "functionName must be a valid Python identifier"),
  starterCode: z.string().min(1),
  visibleTests: z.array(CodingTestCaseSchema).min(2),
  hiddenTests: z.array(CodingTestCaseSchema).min(5),
  ruleChecks: z
    .array(
      z.object({
        ruleName: z.string().min(1),
        mutantCode: z.string().min(1),
      })
    )
    .min(1)
    .max(4),
  progressiveHints: z.object({
    nudge: z.string().min(1),
    approach: z.string().min(1),
    nearSolution: z.string().min(1),
  }),
  expectedComplexity: z.string().optional(),
  referenceSolution: z.string().min(1),
});

const MAX_GENERATION_RETRIES = 2; // Up to 3 total attempts

function buildSampleCodingProblem(): CodingProblem {
  const id = `sample-coding-${crypto.randomUUID().slice(0, 8)}`;
  const hiddenTests = [
    {
      id: "h1",
      description: "Empty event stream",
      args: [[], 10],
      expected: [],
    },
    {
      id: "h2",
      description: "All requests within one burst window",
      args: [
        [
          ["svc-a", 1],
          ["svc-a", 2],
          ["svc-a", 3],
        ],
        5,
      ],
      expected: ["svc-a"],
    },
    {
      id: "h3",
      description: "Multiple services sorted alphabetically on tie",
      args: [
        [
          ["svc-b", 10],
          ["svc-a", 10],
          ["svc-b", 12],
          ["svc-a", 11],
        ],
        5,
      ],
      expected: ["svc-a", "svc-b"],
    },
    {
      id: "h4",
      description: "Events spaced farther than window should not trigger",
      args: [
        [
          ["svc-a", 0],
          ["svc-a", 10],
          ["svc-a", 20],
        ],
        5,
      ],
      expected: [],
    },
  ];

  const problemToken = sealCodingProblemSecrets({
    problemId: id,
    functionName: "find_bursty_services",
    hiddenTests,
    hints: {
      nudge:
        "[SAMPLE HINT 1 - Nudge] Group timestamps by service first, then look at consecutive timestamps for each service.",
      approach:
        "[SAMPLE HINT 2 - Approach] Store timestamps per service in a dictionary, sort each service's timestamps, and check if any adjacent pair differs by at most window_ms.",
      nearSolution:
        "[SAMPLE HINT 3 - Near-Solution] Build a dict mapping service -> list of timestamps. For each service, sort its list and check whether timestamps[i] - timestamps[i - 1] <= window_ms for any i >= 1. Collect matching service names and return them sorted.",
    },
    referenceSolution:
      "def find_bursty_services(events, window_ms):\n    by_svc = {}\n    for svc, ts in events:\n        by_svc.setdefault(svc, []).append(ts)\n    res = []\n    for svc, times in by_svc.items():\n        times.sort()\n        for i in range(1, len(times)):\n            if times[i] - times[i - 1] <= window_ms:\n                res.append(svc)\n                break\n    return sorted(res)\n",
    expectedComplexity: "Time O(n log n), Space O(n)",
  });

  return {
    id,
    title: "[SAMPLE DATA] Bursty Service Detector",
    difficulty: "easy",
    statement:
      "[SAMPLE DATA] Given a list of telemetry events where each event is [service_name, timestamp_ms] and an integer window_ms, return a sorted list of unique service names that recorded at least two events within window_ms of each other (inclusive, meaning abs(t2 - t1) <= window_ms).",
    constraints: [
      "0 <= len(events) <= 10^4",
      "window_ms >= 0",
      "Timestamps may appear in unsorted order",
    ],
    examples: [
      {
        input: 'events = [["auth", 100], ["pay", 200], ["auth", 105]], window_ms = 10',
        output: '["auth"]',
        explanation: "auth has events at 100 and 105 (difference 5 <= 10).",
      },
      {
        input: 'events = [["auth", 10], ["auth", 50]], window_ms = 10',
        output: "[]",
        explanation: "The gap is 40ms, which exceeds window_ms = 10.",
      },
    ],
    functionName: "find_bursty_services",
    starterCode:
      'def find_bursty_services(events: list[list], window_ms: int) -> list[str]:\n    """Return sorted unique service names with >= 2 events within window_ms."""\n    # Write your solution here\n    pass\n',
    visibleTests: [
      {
        id: "v1",
        description: "Example 1: single bursty service",
        args: [
          [
            ["auth", 100],
            ["pay", 200],
            ["auth", 105],
          ],
          10,
        ],
        expected: ["auth"],
      },
      {
        id: "v2",
        description: "Example 2: no service within window",
        args: [
          [
            ["auth", 10],
            ["auth", 50],
          ],
          10,
        ],
        expected: [],
      },
    ],
    hiddenTestCount: hiddenTests.length,
    problemToken,
    expectedComplexity: "Time O(n log n), Space O(n)",
  };
}

export async function POST(request: Request) {
  try {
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

    const parsed = CodingProblemRequestSchema.safeParse(body);
    if (!parsed.success) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message:
          parsed.error.issues[0]?.message || "Invalid coding problem request.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    const { intake, brief } = parsed.data;

    // Coding Mode is strictly restricted to technical rounds.
    if (intake.round !== "technical") {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message:
          "Live Coding Mode is only available for Technical interview rounds.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    if (isSampleModeEnabled()) {
      return NextResponse.json(
        { problem: buildSampleCodingProblem() },
        { status: 200 }
      );
    }

    const rateLimited = enforceGeminiRateLimit(request);
    if (rateLimited) return rateLimited;

    const ai = getGeminiClient();
    await assertServerPyodideFilesPresent();
    let previousFailure: ProblemGenerationFailureFeedback | undefined;
    let lastErrorDetail = "";

    for (let attempt = 1; attempt <= MAX_GENERATION_RETRIES + 1; attempt += 1) {
      const { response } = await generateContentWithFallback(
        ai,
        "coding_problem",
        {
          contents: buildCodingProblemPrompt({
            intake,
            brief,
            previousFailure,
          }),
          config: {
            systemInstruction: CODING_PROBLEM_SYSTEM_INSTRUCTION,
            responseMimeType: "application/json",
            temperature: attempt === 1 ? 0.55 : 0.25,
          },
        }
      );

      const rawText = response.text?.trim();
      if (!rawText) {
        lastErrorDetail = "Empty model response";
        previousFailure = {
          attempt,
          summary: "Previous attempt returned an empty response.",
          failedTests: [],
        };
        continue;
      }

      let rawJson: unknown;
      try {
        rawJson = JSON.parse(extractJsonString(rawText));
      } catch {
        lastErrorDetail = "Invalid JSON returned by model";
        previousFailure = {
          attempt,
          summary: "Previous attempt returned malformed JSON.",
          failedTests: [],
        };
        continue;
      }

      const validated = RawGeneratedProblemSchema.safeParse(rawJson);
      if (!validated.success) {
        lastErrorDetail = validated.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ");
        previousFailure = {
          attempt,
          summary: `Schema validation failed: ${lastErrorDetail}`,
          failedTests: [],
        };
        continue;
      }

      const candidate = validated.data;
      const allTests = [...candidate.visibleTests, ...candidate.hiddenTests];

      // Server-side Pyodide verification: referenceSolution MUST pass 100% of visible & hidden tests!
      const verification = await verifyReferenceSolutionInPyodide({
        code: candidate.referenceSolution,
        functionName: candidate.functionName,
        tests: allTests,
      });

      if (!verification.allPassed) {
        console.warn(
          `[InterBuddy] Coding problem attempt ${attempt} failed Pyodide verification (${verification.passedCount}/${verification.totalCount} passed).`
        );
        lastErrorDetail = `Reference solution passed only ${verification.passedCount}/${verification.totalCount} tests.`;
        previousFailure = {
          attempt,
          summary: lastErrorDetail,
          failedTests: verification.failures.slice(0, 6),
        };
        continue;
      }

      const evaluateMutants = async (
        visTests: typeof candidate.visibleTests,
        hidTests: typeof candidate.hiddenTests
      ) => {
        const weak: Array<{
          ruleIndex: number;
          ruleName: string;
          mutantCode: string;
          visibleWrongAnswers: number;
          hiddenWrongAnswers: number;
          mutantError?: string;
        }> = [];

        for (let rIdx = 0; rIdx < candidate.ruleChecks.length; rIdx += 1) {
          const rc = candidate.ruleChecks[rIdx];
          const visMutant = await verifyReferenceSolutionInPyodide({
            code: rc.mutantCode,
            functionName: candidate.functionName,
            tests: visTests,
          });
          const hidMutant = await verifyReferenceSolutionInPyodide({
            code: rc.mutantCode,
            functionName: candidate.functionName,
            tests: hidTests,
          });

          const visibleWrongAnswers = visMutant.failures.filter((f) => !f.error).length;
          const hiddenWrongAnswers = hidMutant.failures.filter((f) => !f.error).length;

          if (visibleWrongAnswers < 1 || hiddenWrongAnswers < 2) {
            const mutantError =
              visMutant.failures.find((f) => f.error)?.error ||
              hidMutant.failures.find((f) => f.error)?.error;
            weak.push({
              ruleIndex: rIdx,
              ruleName: rc.ruleName,
              mutantCode: rc.mutantCode,
              visibleWrongAnswers,
              hiddenWrongAnswers,
              mutantError,
            });
          }
        }
        return weak;
      };

      // Server-side drop-one-rule mutant verification:
      // Every stated rule MUST be discriminated by >= 1 visible example AND >= 2 hidden tests
      // where skipping ONLY that rule produces a clean wrong answer (not a syntax/runtime crash).
      const activeVisibleTests = [...candidate.visibleTests];
      const activeExamples = [...candidate.examples];
      const activeHiddenTests = [...candidate.hiddenTests];
      let weakRules = await evaluateMutants(activeVisibleTests, activeHiddenTests);

      // Fast targeted test-strengthening repair: if referenceSolution already passed 100% of tests
      // and only 1+ rule checks lacked discriminating tests, ask Gemini (fast model) to add ONLY
      // the missing discriminating test cases rather than regenerating the whole problem from scratch.
      if (weakRules.length > 0) {
        try {
          const RepairSchema = z.object({
            extraVisibleTests: z
              .array(
                CodingTestCaseSchema.extend({
                  exampleInput: z.string().optional(),
                  exampleExplanation: z.string().optional(),
                })
              )
              .default([]),
            extraHiddenTests: z.array(CodingTestCaseSchema).default([]),
          });

          const weakSummary = weakRules
            .map(
              (w) =>
                `- Rule "${w.ruleName}": currently ${w.visibleWrongAnswers} visible wrong (need >= 1), ${w.hiddenWrongAnswers} hidden wrong (need >= 2).\n  Mutant omitting this rule:\n${w.mutantCode}`
            )
            .join("\n\n");

          const repairPrompt = `We have a verified Python coding problem whose referenceSolution passes 100% of tests, but some stated rules need stronger test cases so that skipping a rule produces a DIFFERENT (wrong) answer.

PROBLEM: ${candidate.title}
FUNCTION: ${candidate.functionName}
CONSTRAINTS (EVERY new test MUST strictly obey ALL constraints):
${candidate.constraints.map((c) => `- ${c}`).join("\n")}

REFERENCE SOLUTION:
\`\`\`python
${candidate.referenceSolution}
\`\`\`

WEAK RULES TO STRENGTHEN:
${weakSummary}

Generate ONLY the missing compact test cases where referenceSolution(*args) returns \`expected\` AND the mutant omitting that rule returns a DIFFERENT value (without crashing):
- For each rule with 0 visible wrong answers, add 1 entry to "extraVisibleTests".
- For each rule with < 2 hidden wrong answers, add enough entries to "extraHiddenTests" (1 or 2) so at least 2 hidden tests fail when that rule is omitted.
- Double-check every \`expected\` by tracing the exact referenceSolution above. Never use em dashes.

Return ONLY valid JSON:
{
  "extraVisibleTests": [
    {
      "id": "v_rule1",
      "description": "Concise test description",
      "args": [...],
      "expected": ...,
      "exampleInput": "param = ...",
      "exampleExplanation": "Brief walkthrough showing why this rule changes the output."
    }
  ],
  "extraHiddenTests": [
    {
      "id": "h_rule1_a",
      "description": "Concise test description",
      "args": [...],
      "expected": ...
    }
  ]
}`;

          const { response: repairResp } = await generateContentWithFallback(
            ai,
            "coding_chat",
            {
              contents: repairPrompt,
              config: {
                systemInstruction:
                  "You are a Staff Engineer writing compact, high-signal Python unit tests that discriminate specific problem rules while strictly obeying all stated constraints. Return ONLY valid JSON. Never use em dashes.",
                responseMimeType: "application/json",
                temperature: 0.2,
              },
            }
          );

          const repairRaw = repairResp.text?.trim();
          if (repairRaw) {
            const parsedRepair = RepairSchema.safeParse(
              JSON.parse(extractJsonString(repairRaw))
            );
            if (parsedRepair.success) {
              const { extraVisibleTests, extraHiddenTests } = parsedRepair.data;
              const newTestsToVerify = [
                ...extraVisibleTests.map((t, i) => ({
                  id: `vr${i + 1}`,
                  description: t.description,
                  args: t.args,
                  expected: t.expected,
                })),
                ...extraHiddenTests.map((t, i) => ({
                  id: `hr${i + 1}`,
                  description: t.description,
                  args: t.args,
                  expected: t.expected,
                })),
              ];

              if (newTestsToVerify.length > 0) {
                const repairCheck = await verifyReferenceSolutionInPyodide({
                  code: candidate.referenceSolution,
                  functionName: candidate.functionName,
                  tests: newTestsToVerify,
                });

                const failedIds = new Set(repairCheck.failures.map((f) => f.id));
                const passingExtraVisible = extraVisibleTests.filter(
                  (_, i) => !failedIds.has(`vr${i + 1}`)
                );
                const passingExtraHidden = extraHiddenTests.filter(
                  (_, i) => !failedIds.has(`hr${i + 1}`)
                );

                if (passingExtraVisible.length > 0) {
                  for (const ev of passingExtraVisible) {
                    const nextIdx = activeVisibleTests.length + 1;
                    activeVisibleTests.push({
                      id: `v${nextIdx}`,
                      description: ev.description,
                      args: ev.args,
                      expected: ev.expected,
                    });
                    activeExamples.push({
                      input:
                        ev.exampleInput?.trim() ||
                        ev.args.map((a) => JSON.stringify(a)).join(", "),
                      output: JSON.stringify(ev.expected),
                      explanation: ev.exampleExplanation?.trim() || ev.description,
                    });
                  }
                }

                if (passingExtraHidden.length > 0) {
                  for (const eh of passingExtraHidden) {
                    const nextIdx = activeHiddenTests.length + 1;
                    activeHiddenTests.push({
                      id: `h${nextIdx}`,
                      description: eh.description,
                      args: eh.args,
                      expected: eh.expected,
                    });
                  }
                }

                weakRules = await evaluateMutants(
                  activeVisibleTests,
                  activeHiddenTests
                );
              }
            }
          }
        } catch (repairErr) {
          console.warn(
            "[InterBuddy] Fast test-strengthening repair skipped:",
            repairErr instanceof Error ? repairErr.message : String(repairErr)
          );
        }
      }

      if (weakRules.length > 0) {
        const weakRuleFailures: ProblemGenerationFailureFeedback["failedTests"] =
          weakRules.map((w) => ({
            id: `rule-${w.ruleIndex + 1}`,
            description: `Drop-one-rule check "${w.ruleName}"`,
            expected: ">= 1 visible wrong answer AND >= 2 hidden wrong answers",
            actual: `${w.visibleWrongAnswers}/${activeVisibleTests.length} visible wrong, ${w.hiddenWrongAnswers}/${activeHiddenTests.length} hidden wrong`,
            error: w.mutantError,
          }));
        console.warn(
          `[InterBuddy] Coding problem attempt ${attempt} failed drop-one-rule coverage check (${weakRuleFailures.length} weak rule(s)).`
        );
        lastErrorDetail = `Test suite did not sufficiently exercise all stated rules (${weakRuleFailures.length} rule check(s) failed).`;
        previousFailure = {
          attempt,
          summary:
            "Every stated rule MUST cause a wrong answer on at least 1 visible example AND at least 2 hidden tests when omitted.",
          failedTests: weakRuleFailures,
        };
        continue;
      }

      const problemId = `coding-${crypto.randomUUID().slice(0, 12)}`;
      const sanitizedHints = sanitizeAiOutput(candidate.progressiveHints);
      const sanitizedHiddenTests = sanitizeAiOutput(activeHiddenTests);

      // Seal hidden tests, hints, and referenceSolution strictly on the server.
      const problemToken = sealCodingProblemSecrets({
        problemId,
        functionName: candidate.functionName,
        hiddenTests: sanitizedHiddenTests,
        hints: sanitizedHints,
        referenceSolution: candidate.referenceSolution,
        expectedComplexity: candidate.expectedComplexity
          ? sanitizeAiOutput(candidate.expectedComplexity)
          : undefined,
      });

      // Guarantee 1-to-1 correspondence between examples displayed in the panel and visibleTests run in the console.
      const syncedExamples = activeVisibleTests.map((vt, idx) => {
        const existing = activeExamples[idx];
        if (existing) return existing;
        return {
          input: vt.args.map((a) => JSON.stringify(a)).join(", "),
          output: JSON.stringify(vt.expected),
          explanation: vt.description,
        };
      });

      // Return ONLY client-safe fields (NEVER hiddenTests, progressiveHints, ruleChecks, or referenceSolution).
      const clientProblem: CodingProblem = sanitizeAiOutput({
        id: problemId,
        title: candidate.title.trim(),
        difficulty: candidate.difficulty,
        statement: candidate.statement.trim(),
        constraints: candidate.constraints.map((c) => c.trim()),
        examples: syncedExamples,
        functionName: candidate.functionName.trim(),
        starterCode: candidate.starterCode,
        visibleTests: activeVisibleTests,
        hiddenTestCount: sanitizedHiddenTests.length,
        problemToken,
        expectedComplexity: candidate.expectedComplexity?.trim(),
      });

      return NextResponse.json(
        {
          problem: clientProblem,
          verifiedAttempts: attempt,
          ruleChecksVerified: candidate.ruleChecks.length,
        },
        { status: 200 }
      );
    }

    throw new GeminiServiceError({
      code: "PARSE_ERROR",
      status: 502,
      message:
        "Could not generate a coding problem whose hidden tests passed server verification after 3 attempts. Please click Generate Problem to try again.",
      details: lastErrorDetail,
    });
  } catch (error) {
    if (error instanceof PyodideRuntimeError) {
      console.error("[InterBuddy] Server Pyodide runtime error:", error.message);
      const payload: ApiErrorPayload = {
        code: "PYTHON_RUNTIME_UNAVAILABLE",
        message:
          "Python runtime unavailable on server. Coding Mode verification could not start.",
        details: error.message,
      };
      return NextResponse.json(payload, { status: 503 });
    }
    const mapped = mapGeminiError(error);
    return NextResponse.json(mapped.toPayload(), { status: mapped.status });
  }
}
