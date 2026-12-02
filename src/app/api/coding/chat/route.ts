import { NextResponse } from "next/server";
import { z } from "zod";
import { unsealCodingProblemSecrets } from "@/lib/coding/vault";
import {
  extractJsonString,
  GeminiServiceError,
  generateContentWithFallback,
  getGeminiClient,
  mapGeminiError,
} from "@/lib/gemini/client";
import { enforceGeminiRateLimit } from "@/lib/rate-limit/gemini";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import { stripEmDashes } from "@/lib/text/sanitize";
import {
  CODING_HINT_TIERS,
  IntakeSchema,
  TranscriptEntrySchema,
  type ApiErrorPayload,
} from "@/lib/types/interview";
import {
  buildCodingInterviewerPrompt,
  CODING_INTERVIEWER_SYSTEM_INSTRUCTION,
} from "@/prompts/coding-interviewer";

const CodingChatRequestSchema = z.object({
  intake: IntakeSchema,
  problemId: z.string().min(1),
  problemToken: z.string().optional(),
  problemTitle: z.string().min(1),
  problemStatement: z.string().min(1),
  constraints: z.array(z.string()).default([]),
  functionName: z.string().min(1),
  code: z.string(),
  lastStdout: z.string().optional(),
  lastError: z.string().optional(),
  lastVisibleResults: z
    .array(
      z.object({
        testId: z.string(),
        description: z.string(),
        passed: z.boolean(),
        actual: z.string().optional(),
        expected: z.string().optional(),
        error: z.string().optional(),
        hidden: z.boolean().optional(),
      })
    )
    .optional(),
  hintsRevealed: z
    .array(
      z.object({
        level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
        tier: z.enum(CODING_HINT_TIERS),
        text: z.string(),
        revealedAt: z.string(),
      })
    )
    .default([]),
  transcript: z.array(TranscriptEntrySchema).min(1),
});

const RawChatResponseSchema = z.object({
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

    const parsed = CodingChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message:
          parsed.error.issues[0]?.message || "Invalid coding chat request.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    const data = parsed.data;

    if (isSampleModeEnabled()) {
      const lastUser = [...data.transcript]
        .reverse()
        .find((t) => t.role === "candidate");
      const snippet = (lastUser?.text ?? "your approach").slice(0, 60);
      return NextResponse.json(
        {
          message: `[SAMPLE DATA] Thanks for walking through "${snippet}". Looking at your current ${data.functionName} implementation, what time and space complexity does it have, and how does it behave on an empty input?`,
        },
        { status: 200 }
      );
    }

    const secrets = unsealCodingProblemSecrets(
      data.problemId,
      data.problemToken
    );

    const rateLimited = enforceGeminiRateLimit(request);
    if (rateLimited) return rateLimited;

    const ai = getGeminiClient();
    const { response } = await generateContentWithFallback(ai, "coding_chat", {
      contents: buildCodingInterviewerPrompt({
        intake: data.intake,
        problemTitle: data.problemTitle,
        problemStatement: data.problemStatement,
        constraints: data.constraints,
        functionName: data.functionName,
        expectedComplexity: secrets?.expectedComplexity,
        code: data.code,
        lastStdout: data.lastStdout,
        lastError: data.lastError,
        lastVisibleResults: data.lastVisibleResults,
        hintsRevealed: data.hintsRevealed,
        transcript: data.transcript,
      }),
      config: {
        systemInstruction: CODING_INTERVIEWER_SYSTEM_INSTRUCTION,
        responseMimeType: "application/json",
        temperature: 0.4,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message: "The interviewer returned an empty reply. Please try again.",
      });
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(extractJsonString(rawText));
    } catch {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message: "Could not parse the interviewer's response. Please try again.",
      });
    }

    const validated = RawChatResponseSchema.safeParse(rawJson);
    if (!validated.success) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message: "Unexpected coding interviewer response format.",
      });
    }

    return NextResponse.json(
      { message: stripEmDashes(validated.data.message.trim()) },
      { status: 200 }
    );
  } catch (error) {
    const mapped = mapGeminiError(error);
    return NextResponse.json(mapped.toPayload(), { status: mapped.status });
  }
}
