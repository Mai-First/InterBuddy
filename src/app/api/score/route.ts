import { NextResponse } from "next/server";
import { z } from "zod";
import {
  extractJsonString,
  GeminiServiceError,
  getGeminiClient,
  getGeminiModelName,
  mapGeminiError,
} from "@/lib/gemini/client";
import { buildSampleFeedback } from "@/lib/sample/data";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import {
  IntakeSchema,
  ResearchBriefSchema,
  RUBRIC_TYPES,
  RubricCriterionScoreSchema,
  TranscriptEntrySchema,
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

const ScoreRequestSchema = z.object({
  intake: IntakeSchema,
  brief: ResearchBriefSchema.optional(),
  rubricType: z.enum(RUBRIC_TYPES),
  transcript: z.array(TranscriptEntrySchema),
  code: z.string().optional(),
  problemTitle: z.string().optional(),
  problemStatement: z.string().optional(),
  hintsRevealed: z
    .array(
      z.object({
        level: z.number().int().min(1).max(3),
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
    const candidateTurns = data.transcript.filter(
      (entry) => entry.role === "candidate"
    );

    if (candidateTurns.length === 0 && !data.code?.trim()) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message:
          "Answer at least one question (or write code) before generating feedback.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    if (isSampleModeEnabled()) {
      const hiddenTotal = data.hiddenResults?.length;
      const hiddenPassed = data.hiddenResults?.filter((r) => r.passed).length;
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

    const ai = getGeminiClient();
    const model = getGeminiModelName();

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
          hintsRevealed: data.hintsRevealed,
          visibleResults: data.visibleResults,
          hiddenResults: data.hiddenResults,
        })
      : buildBehavioralScoringPrompt({
          intake: data.intake,
          brief: data.brief,
          transcript: data.transcript,
        });

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        temperature: 0.2,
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

    const hiddenTotal = data.hiddenResults?.length;
    const hiddenPassed = data.hiddenResults?.filter((r) => r.passed).length;

    const feedback: InterviewFeedback = {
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
    };

    return NextResponse.json({ feedback }, { status: 200 });
  } catch (error) {
    const mapped = mapGeminiError(error);
    return NextResponse.json(mapped.toPayload(), { status: mapped.status });
  }
}
