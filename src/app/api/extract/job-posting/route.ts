import { NextResponse } from "next/server";
import { z } from "zod";
import {
  generateContentWithFallback,
  getGeminiClient,
  mapGeminiError,
} from "@/lib/gemini/client";
import { enforceGeminiRateLimit } from "@/lib/rate-limit/gemini";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import { stripEmDashes } from "@/lib/text/sanitize";
import type { ApiErrorPayload } from "@/lib/types/interview";

const MAX_JD_CHARS = 15000;
const UNREADABLE_LINK_TOKEN = "[[UNREADABLE_JOB_LINK]]";

const JobPostingLinkSchema = z.object({
  url: z.string().trim().min(1, "Please enter a job posting URL.").max(2048),
});

interface UrlMetadataEntry {
  retrievedUrl?: string;
  urlRetrievalStatus?: string;
}

function parseSafeHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) return null;
    return parsed;
  } catch {
    return null;
  }
}

function looksLikeUnreadableRefusal(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes(UNREADABLE_LINK_TOKEN.toLowerCase())) return true;
  if (text.trim().length < 60) return true;
  const refusalPatterns = [
    "i cannot access",
    "i can't access",
    "unable to access",
    "unable to retrieve",
    "could not access",
    "cannot browse",
    "sign in to view",
    "log in to view",
    "access denied",
    "403 forbidden",
    "404 not found",
  ];
  return (
    text.trim().length < 320 &&
    refusalPatterns.some((pat) => lower.includes(pat))
  );
}

/**
 * Extracts job posting text from an http/https URL using Gemini's URL context tool
 * (never performs a raw server-side fetch, avoiding SSRF).
 */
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

    const parsed = JobPostingLinkSchema.safeParse(body);
    if (!parsed.success) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message || "Please enter a valid URL.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    const safeUrl = parseSafeHttpUrl(parsed.data.url);
    if (!safeUrl) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message: "Only http:// and https:// job posting links are supported.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    if (isSampleModeEnabled()) {
      return NextResponse.json(
        {
          readable: true,
          text: `[SAMPLE DATA] Extracted job posting placeholder from ${safeUrl.toString()}. Review and edit before starting.`,
        },
        { status: 200 }
      );
    }

    const rateLimited = enforceGeminiRateLimit(request);
    if (rateLimited) return rateLimited;

    const ai = getGeminiClient();
    const { response } = await generateContentWithFallback(ai, "research", {
      contents: `Read the job posting page at ${safeUrl.toString()} and extract ONLY the job posting text (role title, team/about the role, responsibilities, basic qualifications, preferred qualifications, and key skills).

STRICT RULES:
1. Extract ONLY text that is actually on that page. Do NOT invent, guess, or infer job details from memory if the page cannot be read.
2. If the page is blocked, login-walled (such as LinkedIn, Workday, or private portals), returns an error, or does not contain a readable job description, output ONLY the exact token: ${UNREADABLE_LINK_TOKEN}
3. Return clean plain text only (no markdown code fences, no preamble or commentary, and never use em dashes).`,
      config: {
        tools: [{ urlContext: {} }],
        temperature: 0.1,
      },
    });

    const candidate = response.candidates?.[0] as
      | { urlContextMetadata?: { urlMetadata?: UrlMetadataEntry[] } }
      | undefined;
    const urlMeta = candidate?.urlContextMetadata?.urlMetadata;
    const allFailed =
      Array.isArray(urlMeta) &&
      urlMeta.length > 0 &&
      urlMeta.every(
        (m) =>
          m.urlRetrievalStatus &&
          m.urlRetrievalStatus !== "URL_RETRIEVAL_STATUS_SUCCESS"
      );

    const raw = response.text?.trim() ?? "";

    if (allFailed || looksLikeUnreadableRefusal(raw)) {
      return NextResponse.json(
        {
          readable: false,
          message: "Couldn't read that link, please paste the description text.",
        },
        { status: 200 }
      );
    }

    const cleaned = stripEmDashes(raw).replace(/\r\n/g, "\n").trim();
    const truncated = cleaned.length > MAX_JD_CHARS;
    const text = truncated ? cleaned.slice(0, MAX_JD_CHARS) : cleaned;

    return NextResponse.json(
      {
        readable: true,
        text,
        truncated,
      },
      { status: 200 }
    );
  } catch (error) {
    const mapped = mapGeminiError(error);
    if (mapped.code === "DEMO_RATE_LIMIT" || mapped.code === "MISSING_API_KEY") {
      return NextResponse.json(mapped.toPayload(), { status: mapped.status });
    }
    return NextResponse.json(
      {
        readable: false,
        message: "Couldn't read that link, please paste the description text.",
      },
      { status: 200 }
    );
  }
}
