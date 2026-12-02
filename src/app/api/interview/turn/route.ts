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
import { buildSampleInterviewerTurn } from "@/lib/sample/data";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import { stripEmDashes } from "@/lib/text/sanitize";
import {
  IntakeSchema,
  MockInterviewPlanSchema,
  TranscriptEntrySchema,
  type ApiErrorPayload,
} from "@/lib/types/interview";
import {
  buildInterviewerTurnPrompt,
  INTERVIEWER_TURN_SYSTEM_INSTRUCTION,
} from "@/prompts/interviewer-turn";

const TurnRequestSchema = z.object({
  intake: IntakeSchema,
  plan: MockInterviewPlanSchema,
  transcript: z.array(TranscriptEntrySchema).min(1),
  currentQuestionIndex: z.number().int().nonnegative(),
  followUpsAskedForCurrentQuestion: z.number().int().min(0).max(5),
});

const RawTurnResponseSchema = z.object({
  action: z.enum(["follow_up", "next_question", "complete"]),
  message: z.string().min(1),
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

    const parsed = TurnRequestSchema.safeParse(body);
    if (!parsed.success) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message:
          parsed.error.issues[0]?.message || "Invalid interview turn request.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    const {
      intake,
      plan,
      transcript,
      currentQuestionIndex,
      followUpsAskedForCurrentQuestion,
    } = parsed.data;

    if (isSampleModeEnabled()) {
      return NextResponse.json(
        buildSampleInterviewerTurn({
          intake,
          plan,
          transcript,
          currentQuestionIndex,
          followUpsAskedForCurrentQuestion,
        }),
        { status: 200 }
      );
    }

    const rateLimited = enforceGeminiRateLimit(request);
    if (rateLimited) return rateLimited;

    const ai = getGeminiClient();

    const { response } = await generateContentWithFallback(ai, "turn", {
      contents: buildInterviewerTurnPrompt({
        intake,
        plan,
        transcript,
        currentQuestionIndex,
        followUpsAskedForCurrentQuestion,
      }),
      config: {
        systemInstruction: INTERVIEWER_TURN_SYSTEM_INSTRUCTION,
        responseMimeType: "application/json",
        temperature: 0.45,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message: "The interviewer returned an empty response. Please try again.",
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
          "Could not parse the interviewer's response. Please try again.",
      });
    }

    const validated = RawTurnResponseSchema.safeParse(rawJson);
    if (!validated.success) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message: "Unexpected interviewer turn format. Please try again.",
      });
    }

    const isLastQuestion = currentQuestionIndex >= plan.questions.length - 1;
    let action = validated.data.action;

    // Hard guardrails: max 2 follow-ups per main question, and never advance past final question.
    if (followUpsAskedForCurrentQuestion >= 2 && action === "follow_up") {
      action = isLastQuestion ? "complete" : "next_question";
    }
    if (isLastQuestion && action === "next_question") {
      action = "complete";
    }

    const nextQuestionIndex =
      action === "next_question"
        ? Math.min(currentQuestionIndex + 1, plan.questions.length - 1)
        : currentQuestionIndex;

    const nextFollowUpCount =
      action === "follow_up" ? followUpsAskedForCurrentQuestion + 1 : 0;

    return NextResponse.json(
      {
        action,
        message: stripEmDashes(validated.data.message.trim()),
        nextQuestionIndex,
        nextFollowUpCount,
      },
      { status: 200 }
    );
  } catch (error) {
    const mapped = mapGeminiError(error);
    return NextResponse.json(mapped.toPayload(), { status: mapped.status });
  }
}
