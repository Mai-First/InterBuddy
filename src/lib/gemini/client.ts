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

export function getGeminiModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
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
        "GEMINI_API_KEY is not configured on the server. Add it to .env.local and restart the dev server.",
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

  if (
    statusMatch === 503 ||
    lower.includes("503") ||
    lower.includes("high demand") ||
    lower.includes("unavailable")
  ) {
    return new GeminiServiceError({
      code: "UPSTREAM_ERROR",
      status: 503,
      message:
        "This Gemini model is temporarily experiencing high demand (HTTP 503). Please try again in a few seconds.",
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
