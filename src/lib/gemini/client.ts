import { GoogleGenAI } from "@google/genai";
import type { ApiErrorPayload } from "@/lib/types/interview";

export class GeminiServiceError extends Error {
  readonly code: ApiErrorPayload["code"];
  readonly status: number;
  readonly retryAfterSeconds?: number;
  readonly details?: string;

  constructor(params: {
    code: ApiErrorPayload["code"];
    message: string;
    status: number;
    retryAfterSeconds?: number;
    details?: string;
  }) {
    super(params.message);
    this.name = "GeminiServiceError";
    this.code = params.code;
    this.status = params.status;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.details = params.details;
  }

  toPayload(): ApiErrorPayload {
    return {
      code: this.code,
      message: this.message,
      ...(this.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: this.retryAfterSeconds }
        : {}),
      ...(this.details ? { details: this.details } : {}),
    };
  }
}

export type GeminiTask =
  | "research"
  | "scoring"
  | "plan"
  | "turn"
  | "coding_problem"
  | "coding_chat";

export const GEMINI_FLASH_MODEL = "gemini-3.5-flash";
export const GEMINI_FLASH_LITE_MODEL = "gemini-3.5-flash-lite";

export interface ModelRoutingPlan {
  primary: string;
  fallback?: string;
}

/**
 * Returns primary and fallback models per task.
 * - If GEMINI_MODEL is explicitly set in the environment, it overrides everything.
 * - Otherwise:
 *   - research, scoring & coding_problem -> gemini-3.5-flash (fallback: gemini-3.5-flash-lite on 503/overload)
 *   - turn, plan & coding_chat -> gemini-3.5-flash-lite for lowest conversational latency (fallback: gemini-3.5-flash)
 */
export function getModelPlanForTask(task: GeminiTask): ModelRoutingPlan {
  const override = process.env.GEMINI_MODEL?.trim();
  if (override) {
    return { primary: override };
  }

  if (task === "research" || task === "scoring" || task === "coding_problem") {
    return {
      primary: GEMINI_FLASH_MODEL,
      fallback: GEMINI_FLASH_LITE_MODEL,
    };
  }

  return {
    primary: GEMINI_FLASH_LITE_MODEL,
    fallback: GEMINI_FLASH_MODEL,
  };
}

export function getGeminiModelName(task: GeminiTask = "turn"): string {
  return getModelPlanForTask(task).primary;
}

export function isOverloadOrUnavailableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const statusMatch =
    (typeof error === "object" &&
      error !== null &&
      "status" in error &&
      typeof (error as { status: unknown }).status === "number" &&
      (error as { status: number }).status) ||
    undefined;

  const lower = message.toLowerCase();
  return (
    statusMatch === 503 ||
    statusMatch === 504 ||
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("overload") ||
    lower.includes("temporarily unavailable")
  );
}

type GenerateContentParams = Omit<
  Parameters<GoogleGenAI["models"]["generateContent"]>[0],
  "model"
>;

/**
 * Invokes Gemini `generateContent` using the task's primary model, falling back
 * automatically to the secondary model on HTTP 503 / overload errors.
 */
export async function generateContentWithFallback(
  ai: GoogleGenAI,
  task: GeminiTask,
  params: GenerateContentParams
): Promise<{
  response: Awaited<ReturnType<GoogleGenAI["models"]["generateContent"]>>;
  modelUsed: string;
}> {
  const plan = getModelPlanForTask(task);

  try {
    const response = await ai.models.generateContent({
      ...params,
      model: plan.primary,
    });
    return { response, modelUsed: plan.primary };
  } catch (primaryError) {
    if (plan.fallback && isOverloadOrUnavailableError(primaryError)) {
      console.warn(
        `[InterBuddy] ${plan.primary} overloaded/unavailable for task "${task}"; falling back to ${plan.fallback}.`
      );
      const response = await ai.models.generateContent({
        ...params,
        model: plan.fallback,
      });
      return { response, modelUsed: plan.fallback };
    }
    throw primaryError;
  }
}

export function getGeminiClient(): GoogleGenAI {
  if (typeof window !== "undefined") {
    throw new Error("Gemini client must only be invoked on the server.");
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiServiceError({
      code: "MISSING_API_KEY",
      status: 503,
      message:
        "GEMINI_API_KEY is not configured on the server. Set it in your server environment (or .env.local for local dev) and restart the server.",
    });
  }

  return new GoogleGenAI({ apiKey });
}

export function mapGeminiError(error: unknown): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error);
  const statusMatch =
    (typeof error === "object" &&
      error !== null &&
      "status" in error &&
      typeof (error as { status: unknown }).status === "number" &&
      (error as { status: number }).status) ||
    undefined;

  const lower = message.toLowerCase();

  if (
    statusMatch === 429 ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return new GeminiServiceError({
      code: "RATE_LIMITED",
      status: 429,
      retryAfterSeconds: 30,
      message:
        "The Gemini API rate limit or quota was reached. Check your API quota or try again shortly.",
      details: message,
    });
  }

  if (isOverloadOrUnavailableError(error)) {
    return new GeminiServiceError({
      code: "UPSTREAM_ERROR",
      status: 503,
      message:
        "The Gemini model is temporarily experiencing high demand (HTTP 503). Please try again in a few seconds.",
      details: message,
    });
  }

  if (
    statusMatch === 401 ||
    statusMatch === 403 ||
    lower.includes("api key not valid") ||
    lower.includes("invalid api key") ||
    lower.includes("permission_denied")
  ) {
    return new GeminiServiceError({
      code: "MISSING_API_KEY",
      status: 401,
      message:
        "Your GEMINI_API_KEY was rejected by the Gemini API. Double-check the key in .env.local and restart the server.",
      details: message,
    });
  }

  return new GeminiServiceError({
    code: "UPSTREAM_ERROR",
    status: 502,
    message:
      "We ran into an issue contacting the Gemini API. Please try again in a few seconds.",
    details: message,
  });
}

/**
 * Extracts a JSON object from a Gemini text response, stripping optional markdown fences.
 */
export function extractJsonString(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}
