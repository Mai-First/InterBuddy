import { NextResponse } from "next/server";
import { z } from "zod";
import {
  extractJsonString,
  GeminiServiceError,
  generateContentWithFallback,
  getGeminiClient,
  mapGeminiError,
} from "@/lib/gemini/client";
import { enforceGeminiRateLimit } from "@/lib/rate-limit/gemini";
import { buildSampleFeedback } from "@/lib/sample/data";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import {
  buildDeterministicFloorFeedback,
  detectDegenerateCandidateResponse,
} from "@/lib/scoring/guards";
import { sanitizeAiOutput } from "@/lib/text/sanitize";
import {
  IntakeSchema,
  ResearchBriefSchema,
  RUBRIC_TYPES,
  RubricCriterionScoreSchema,
  WeakAnswerRewriteSchema,
  type ApiErrorPayload,
  type InterviewFeedback,
} from "@/lib/types/interview";
import {
  BEHAVIORAL_CRITERIA,
  buildBehavioralScoringPrompt,
  SCORING_BEHAVIORAL_SYSTEM_INSTRUCTION,
} from "@/prompts/scoring-behavioral";
import {
  buildTechnicalScoringPrompt,
  SCORING_TECHNICAL_SYSTEM_INSTRUCTION,
  TECHNICAL_CRITERIA,
} from "@/prompts/scoring-technical";

const CodingTestResultSchema = z.object({
  testId: z.string(),
  description: z.string(),
  passed: z.boolean(),
  actual: z.string().optional(),
  expected: z.string().optional(),
  error: z.string().optional(),
  hidden: z.boolean().optional(),
});

// Allow empty/whitespace candidate text here so deterministic server guards can score it 1/4 cleanly.
const ScoreTranscriptEntrySchema = z.object({
  id: z.string().min(1),
  role: z.enum(["interviewer", "candidate"]),
  text: z.string(),
  timestamp: z.string(),
  questionIndex: z.number().int().nonnegative(),
  isFollowUp: z.boolean().optional(),
  durationSeconds: z.number().int().nonnegative().optional(),
  inputMethod: z.enum(["text", "voice"]).optional(),
});

const ScoreRequestSchema = z.object({
  intake: IntakeSchema,
  brief: ResearchBriefSchema.optional(),
  rubricType: z.enum(RUBRIC_TYPES),
  transcript: z.array(ScoreTranscriptEntrySchema),
  code: z.string().optional(),
  starterCode: z.string().optional(),
  problemTitle: z.string().optional(),
  problemStatement: z.string().optional(),
  expectedComplexity: z.string().optional(),
  hintsRevealed: z
    .array(
      z.object({
        level: z.number().int().min(1).max(3),
        tier: z.string().optional(),
        text: z.string(),
      })
    )
    .optional(),
  visibleResults: z.array(CodingTestResultSchema).optional(),
  hiddenResults: z.array(CodingTestResultSchema).optional(),
});

const RawScoreResponseSchema = z.object({
  summary: z.string().min(1),
  criteria: z.array(RubricCriterionScoreSchema).length(6),
  topImprovements: z.array(z.string().min(1)).min(1).max(3),
  strongerRewrite: WeakAnswerRewriteSchema,
});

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

    const parsed = ScoreRequestSchema.safeParse(body);
    if (!parsed.success) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message:
          parsed.error.issues[0]?.message || "Invalid scoring request payload.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    const data = parsed.data;
    const hiddenTotal = data.hiddenResults?.length;
    const hiddenPassed = data.hiddenResults?.filter((r) => r.passed).length;

    if (isSampleModeEnabled()) {
      return NextResponse.json(
        {
          feedback: buildSampleFeedback({
            intake: data.intake,
            rubricType: data.rubricType,
            transcript: data.transcript,
            code: data.code,
            hintsRevealed: data.hintsRevealed,
            hiddenTestsPassed: hiddenPassed,
            hiddenTestsTotal: hiddenTotal,
          }),
        },
        { status: 200 }
      );
    }

    const rateLimited = enforceGeminiRateLimit(request);
    if (rateLimited) return rateLimited;

    // Require Gemini API key configuration in live mode before running deterministic guards
    // so missing-key error handling stays consistent across every live API call.
    const ai = getGeminiClient();

    // Deterministic server-side floor: empty, one-word, ultra-short, trivial starter code,
    // or non-language gibberish always scores 1/4 on every criterion without relying on the LLM.
    const degenerate = detectDegenerateCandidateResponse({
      transcript: data.transcript,
      code: data.code,
      starterCode: data.starterCode,
    });
    if (degenerate) {
      const floorFeedback = sanitizeAiOutput(
        buildDeterministicFloorFeedback({
          intake: data.intake,
          rubricType: data.rubricType,
          transcript: data.transcript,
          detection: degenerate,
          isCodingSession: Boolean(
            data.code !== undefined || data.problemTitle
          ),
          hintsRevealedCount: data.hintsRevealed?.length,
          hiddenTestsPassed: hiddenPassed,
          hiddenTestsTotal: hiddenTotal,
        })
      );
      return NextResponse.json({ feedback: floorFeedback }, { status: 200 });
    }

    const isTechnical = data.rubricType === "technical";
    const systemInstruction = isTechnical
      ? SCORING_TECHNICAL_SYSTEM_INSTRUCTION
      : SCORING_BEHAVIORAL_SYSTEM_INSTRUCTION;

    const prompt = isTechnical
      ? buildTechnicalScoringPrompt({
          intake: data.intake,
          brief: data.brief,
          transcript: data.transcript,
          code: data.code,
          problemTitle: data.problemTitle,
          problemStatement: data.problemStatement,
          expectedComplexity: data.expectedComplexity,
          hintsRevealed: data.hintsRevealed,
          visibleResults: data.visibleResults,
          hiddenResults: data.hiddenResults,
        })
      : buildBehavioralScoringPrompt({
          intake: data.intake,
          brief: data.brief,
          transcript: data.transcript,
        });

    const { response } = await generateContentWithFallback(ai, "scoring", {
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        temperature: 0.05,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message: "Gemini returned an empty evaluation. Please try again.",
      });
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(extractJsonString(rawText));
    } catch {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message: "Could not parse the feedback rubric JSON. Please try again.",
      });
    }

    const validated = RawScoreResponseSchema.safeParse(rawJson);
    if (!validated.success) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message:
          "Generated feedback was missing required rubric fields. Please try again.",
        details: validated.error.issues.map((i) => i.message).join("; "),
      });
    }

    const canonicalCriteria = isTechnical
      ? TECHNICAL_CRITERIA
      : BEHAVIORAL_CRITERIA;

    const criteria = validated.data.criteria.map((c, idx) => ({
      ...c,
      id: canonicalCriteria[idx]?.id ?? c.id,
      name: canonicalCriteria[idx]?.name ?? c.name,
    }));

    const averageScore =
      Math.round(
        (criteria.reduce((sum, c) => sum + c.score, 0) / criteria.length) * 10
      ) / 10;

    const feedback: InterviewFeedback = sanitizeAiOutput({
      generatedAt: new Date().toISOString(),
      rubricType: data.rubricType,
      overallScore: averageScore,
      summary: validated.data.summary.trim(),
      criteria,
      topImprovements: validated.data.topImprovements.map((s) => s.trim()),
      strongerRewrite: validated.data.strongerRewrite,
      disclaimer: `This is a practice estimate based on public information, not how ${data.intake.company} actually scores.`,
      ...(data.hintsRevealed !== undefined
        ? { hintsUsedCount: data.hintsRevealed.length }
        : {}),
      ...(hiddenTotal !== undefined && hiddenTotal > 0
        ? { hiddenTestsPassed: hiddenPassed, hiddenTestsTotal: hiddenTotal }
        : {}),
    });

    return NextResponse.json({ feedback }, { status: 200 });
  } catch (error) {
    const mapped = mapGeminiError(error);
    return NextResponse.json(mapped.toPayload(), { status: mapped.status });
  }
}
