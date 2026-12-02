/**
 * Post-processing utilities for AI-generated text.
 *
 * Ensures zero em dashes (—) or spaced double-hyphens appear in any model output,
 * replacing them with natural commas or periods while preserving URLs and IDs.
 */

const SENTENCE_START_AFTER_DASH =
  /\s*—\s*(?=(?:However|Instead|Still|Meanwhile|Otherwise|Also|Additionally|Finally|Next|Now|Let['’]s|Let us|Can |Could |Would |What |How |Why |Tell |Walk |Moving |Speaking |On the other hand|In addition|For example|That said)\b)/g;

/**
 * Replaces em dashes (—) and spaced double-hyphens with periods or commas,
 * and cleans up any adjacent punctuation artifacts.
 */
export function stripEmDashes(text: string): string {
  if (!text) return text;
  if (!text.includes("—") && !text.includes(" -- ")) {
    return text;
  }

  let out = text
    // Replace em dash before clear sentence transitions/questions with a period
    .replace(SENTENCE_START_AFTER_DASH, ". ")
    // Replace remaining em dashes with a comma
    .replace(/\s*—\s*/g, ", ")
    // Replace spaced double-hyphens used as em dashes
    .replace(/\s+--\s+/g, ", ");

  // Clean up accidental punctuation collisions (e.g., "., ", "?, ", "!, ", ", , ")
  out = out
    .replace(/([.!?]),\s*/g, "$1 ")
    .replace(/,\s*,+/g, ", ")
    .replace(/\.\s*\./g, ".")
    .replace(/\s{2,}/g, " ");

  return out;
}

const SKIP_KEYS = new Set(["id", "url", "domain", "timestamp", "generatedAt"]);

/**
 * Recursively strips em dashes from every string value inside an AI-generated payload,
 * leaving URLs, IDs, and timestamps untouched.
 */
export function sanitizeAiOutput<T>(value: T, keyName?: string): T {
  if (typeof value === "string") {
    if (keyName && SKIP_KEYS.has(keyName)) {
      return value;
    }
    return stripEmDashes(value) as unknown as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAiOutput(item)) as unknown as T;
  }

  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      result[k] = sanitizeAiOutput(v, k);
    }
    return result as T;
  }

  return value;
}
