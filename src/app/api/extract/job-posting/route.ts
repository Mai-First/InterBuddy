import { NextResponse } from "next/server";
import { z } from "zod";
import {
  generateContentWithFallback,
  getGeminiClient,
  mapGeminiError,
} from "@/lib/gemini/client";
import {
  extractReadableTextFromHtml,
  SafeFetchError,
  safeFetchPublicPage,
  validatePublicUrl,
} from "@/lib/network/safe-fetch";
import { enforceGeminiRateLimit } from "@/lib/rate-limit/gemini";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import { stripEmDashes } from "@/lib/text/sanitize";
import type { ApiErrorPayload } from "@/lib/types/interview";

const MAX_PAGE_TEXT_FOR_LLM = 30000;
const MAX_JD_CHARS = 15000;
const MIN_MEANINGFUL_PAGE_CHARS = 300;
const UNREADABLE_LINK_TOKEN = "[[UNREADABLE_JOB_LINK]]";

const JobPostingLinkSchema = z.object({
  url: z.string().trim().min(1, "Please enter a job posting URL.").max(2048),
});

function countAlphaNum(text: string): number {
  const matches = text.match(/[a-zA-Z0-9]/g);
  return matches ? matches.length : 0;
}

/**
 * Fetches a public job posting URL via an SSRF-hardened server-side fetch
 * (strict http/https + ports 80/443 + DNS IP validation & pinning + manual
 * redirect re-validation + 8s timeout + 2 MB limit), strips HTML to plain text,
 * and asks Gemini (without any tools) to extract ONLY the job posting text.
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

    let safeUrl: URL;
    try {
      safeUrl = validatePublicUrl(parsed.data.url);
    } catch (err) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message:
          err instanceof SafeFetchError
            ? err.message
            : "Only public http:// and https:// job posting links are supported.",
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

    let fetched;
    try {
      fetched = await safeFetchPublicPage(safeUrl.toString());
    } catch (fetchErr) {
      if (fetchErr instanceof SafeFetchError) {
        console.warn("[InterBuddy] Job posting fetch unreadable:", {
          host: safeUrl.hostname,
          code: fetchErr.code,
          status: fetchErr.statusCode,
          message: fetchErr.message,
        });
      } else {
        console.error("[InterBuddy] Job posting fetch unexpected error:", {
          host: safeUrl.hostname,
          message:
            fetchErr instanceof Error ? fetchErr.message : String(fetchErr),
        });
      }
      return NextResponse.json(
        {
          readable: false,
          message: "Couldn't read that link, please paste the description text.",
        },
        { status: 200 }
      );
    }

    const pageText = extractReadableTextFromHtml(
      fetched.body,
      fetched.contentType
    );
    const meaningfulChars = countAlphaNum(pageText);

    if (meaningfulChars < MIN_MEANINGFUL_PAGE_CHARS) {
      console.warn("[InterBuddy] Job posting page had insufficient readable text:", {
        host: safeUrl.hostname,
        status: fetched.statusCode,
        meaningfulChars,
        preview: pageText.slice(0, 100),
      });
      return NextResponse.json(
        {
          readable: false,
          message: "Couldn't read that link, please paste the description text.",
        },
        { status: 200 }
      );
    }

    const truncatedPageText = pageText.slice(0, MAX_PAGE_TEXT_FOR_LLM);
    const ai = getGeminiClient();

    const { response } = await generateContentWithFallback(ai, "coding_chat", {
      contents: `Extract ONLY the job posting text from the webpage text below (role title, company/team overview, responsibilities, basic qualifications, preferred qualifications, skills, and location/compensation if present).

STRICT RULES:
1. Extract ONLY details explicitly present in the webpage text below. NEVER invent, guess, or add details not in the text.
2. If the text below is NOT a real job posting (for example, a login wall, 404/not-found page, bot check, or generic careers homepage without a specific job description), respond with ONLY the exact token: ${UNREADABLE_LINK_TOKEN}
3. Output clean plain text only (no markdown code fences, no preamble or commentary, and never use em dashes).

WEBPAGE TEXT (from ${fetched.finalUrl}):
${truncatedPageText}`,
      config: {
        temperature: 0.1,
      },
    });

    const raw = response.text?.trim() ?? "";

    if (
      !raw ||
      raw.includes(UNREADABLE_LINK_TOKEN) ||
      countAlphaNum(raw) < 60
    ) {
      console.warn("[InterBuddy] Job posting extraction marked unreadable:", {
        host: safeUrl.hostname,
        fetchStatus: fetched.statusCode,
        meaningfulChars,
        modelPreview: raw.slice(0, 100),
      });
      return NextResponse.json(
        {
          readable: false,
          message: "Couldn't read that link, please paste the description text.",
        },
        { status: 200 }
      );
    }

    const cleaned = stripEmDashes(raw)
      .replace(/\r\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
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
    console.error("[InterBuddy] /api/extract/job-posting error:", {
      status: mapped.status,
      code: mapped.code,
      message: error instanceof Error ? error.message : String(error),
    });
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
