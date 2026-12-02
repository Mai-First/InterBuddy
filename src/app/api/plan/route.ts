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
import { buildSampleInterviewPlan } from "@/lib/sample/data";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import { sanitizeAiOutput } from "@/lib/text/sanitize";
import {
  IntakeSchema,
  InterviewerPersonaSchema,
  PlannedQuestionSchema,
  ResearchBriefSchema,
  type ApiErrorPayload,
  type MockInterviewPlan,
} from "@/lib/types/interview";
import {
  buildInterviewPlanPrompt,
  INTERVIEW_PLAN_SYSTEM_INSTRUCTION,
} from "@/prompts/interview-plan";

const PlanRequestSchema = z.object({
  intake: IntakeSchema,
  brief: ResearchBriefSchema.optional(),
});

const RawPlanSchema = z.object({
  persona: InterviewerPersonaSchema,
  questions: z.array(PlannedQuestionSchema).min(4).max(6),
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

    const parsed = PlanRequestSchema.safeParse(body);
    if (!parsed.success) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message:
          parsed.error.issues[0]?.message || "Invalid interview plan request.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    if (isSampleModeEnabled()) {
      return NextResponse.json(
        { plan: buildSampleInterviewPlan(parsed.data.intake) },
        { status: 200 }
      );
    }

    const rateLimited = enforceGeminiRateLimit(request);
    if (rateLimited) return rateLimited;

    const ai = getGeminiClient();

    const { response } = await generateContentWithFallback(ai, "plan", {
      contents: buildInterviewPlanPrompt(parsed.data),
      config: {
        systemInstruction: INTERVIEW_PLAN_SYSTEM_INSTRUCTION,
        responseMimeType: "application/json",
        temperature: 0.4,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message: "Gemini returned an empty interview plan. Please try again.",
      });
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(extractJsonString(rawText));
    } catch {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message:
          "Could not parse the generated interview plan. Please try again.",
      });
    }

    const validated = RawPlanSchema.safeParse(rawJson);
    if (!validated.success) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message:
          "Generated interview plan did not match the expected 4 to 6 question structure. Please try again.",
        details: validated.error.issues.map((i) => i.message).join("; "),
      });
    }

    const plan: MockInterviewPlan = sanitizeAiOutput({
      generatedAt: new Date().toISOString(),
      persona: validated.data.persona,
      questions: validated.data.questions.map((q, idx) => ({
        ...q,
        id: q.id || `q-${idx + 1}`,
        index: idx,
      })),
    });

    return NextResponse.json({ plan }, { status: 200 });
  } catch (error) {
    const mapped = mapGeminiError(error);
    return NextResponse.json(mapped.toPayload(), { status: mapped.status });
  }
}
