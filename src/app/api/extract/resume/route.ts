import mammoth from "mammoth";
import { NextResponse } from "next/server";
import {
  generateContentWithFallback,
  getGeminiClient,
  mapGeminiError,
} from "@/lib/gemini/client";
import { enforceGeminiRateLimit } from "@/lib/rate-limit/gemini";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import { stripEmDashes } from "@/lib/text/sanitize";
import type { ApiErrorPayload } from "@/lib/types/interview";

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_RESUME_CHARS = 15000;
const UNREADABLE_PDF_TOKEN = "[[UNREADABLE_OR_EMPTY_PDF]]";

type SupportedKind = "pdf" | "docx" | "txt";

function detectFileKind(fileName: string, mimeType: string): SupportedKind | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf") || mimeType === "application/pdf") {
    return "pdf";
  }
  if (
    lower.endsWith(".docx") ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return "docx";
  }
  if (lower.endsWith(".txt") || mimeType === "text/plain") {
    return "txt";
  }
  return null;
}

function countAlphaNum(text: string): number {
  const matches = text.match(/[a-zA-Z0-9]/g);
  return matches ? matches.length : 0;
}

/**
 * Extracts plain text from an uploaded resume (PDF, DOCX, or TXT, max 5 MB)
 * strictly in memory without persisting files on the server.
 * PDF extraction uses Gemini with a verbatim-only prompt and counts against
 * the per-IP rate limit.
 */
export async function POST(request: Request) {
  try {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message: "Expected a multipart form upload with a resume file.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    const entry = formData.get("file");
    if (!(entry instanceof File)) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message: "Please choose a PDF, DOCX, or TXT resume file to upload.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    if (entry.size === 0) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message: "That file is empty. Please upload a valid PDF, DOCX, or TXT resume.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    if (entry.size > MAX_FILE_BYTES) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message: "Resume file is too large. Please upload a file up to 5 MB.",
      };
      return NextResponse.json(payload, { status: 413 });
    }

    const kind = detectFileKind(entry.name, entry.type);
    if (!kind) {
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message: "Unsupported file format. Please upload a PDF, DOCX, or TXT file.",
      };
      return NextResponse.json(payload, { status: 400 });
    }

    const buffer = Buffer.from(await entry.arrayBuffer());
    let extracted = "";

    if (kind === "txt") {
      extracted = buffer.toString("utf-8").trim();
      if (countAlphaNum(extracted) < 10) {
        const payload: ApiErrorPayload = {
          code: "VALIDATION_ERROR",
          message:
            "That text file appears empty. Please paste your resume text instead.",
        };
        return NextResponse.json(payload, { status: 422 });
      }
    } else if (kind === "docx") {
      try {
        const result = await mammoth.extractRawText({ buffer });
        extracted = result.value.trim();
      } catch {
        const payload: ApiErrorPayload = {
          code: "VALIDATION_ERROR",
          message:
            "Could not read that DOCX file. Make sure it is a valid .docx document or paste your resume text instead.",
        };
        return NextResponse.json(payload, { status: 422 });
      }
      if (countAlphaNum(extracted) < 10) {
        const payload: ApiErrorPayload = {
          code: "VALIDATION_ERROR",
          message:
            "That DOCX file did not contain readable text. Please paste your resume text instead.",
        };
        return NextResponse.json(payload, { status: 422 });
      }
    } else {
      // PDF: extract via Gemini inline file (counted against per-IP rate limit).
      if (isSampleModeEnabled()) {
        extracted = `[SAMPLE DATA] Extracted resume text placeholder for ${entry.name}. Unset INTERBUDDY_SAMPLE_MODE for real PDF extraction.`;
      } else {
        const rateLimited = enforceGeminiRateLimit(request);
        if (rateLimited) return rateLimited;

        const ai = getGeminiClient();
        const { response } = await generateContentWithFallback(ai, "coding_chat", {
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType: "application/pdf",
                    data: buffer.toString("base64"),
                  },
                },
                {
                  text: `Extract all readable text verbatim from this resume PDF.
STRICT RULES:
1. Copy the text verbatim as clean plain text, preserving section headings and bullet items.
2. Do NOT summarize, paraphrase, comment on, or invent any details.
3. If the PDF is blank or a scanned image with no selectable/readable text, reply with ONLY the exact token: ${UNREADABLE_PDF_TOKEN}
4. Never wrap your output in markdown code fences and never use em dashes.`,
                },
              ],
            },
          ],
          config: {
            temperature: 0.0,
          },
        });

        const raw = response.text?.trim() ?? "";
        if (
          !raw ||
          raw.includes(UNREADABLE_PDF_TOKEN) ||
          countAlphaNum(raw) < 25
        ) {
          const payload: ApiErrorPayload = {
            code: "VALIDATION_ERROR",
            message:
              "Could not extract readable text from that PDF (it may be a scanned image or empty). Please paste your resume text instead.",
          };
          return NextResponse.json(payload, { status: 422 });
        }
        extracted = raw;
      }
    }

    const cleaned = stripEmDashes(extracted).replace(/\r\n/g, "\n").trim();
    const truncated = cleaned.length > MAX_RESUME_CHARS;
    const text = truncated ? cleaned.slice(0, MAX_RESUME_CHARS) : cleaned;

    return NextResponse.json(
      {
        text,
        fileName: entry.name,
        truncated,
      },
      { status: 200 }
    );
  } catch (error) {
    const mapped = mapGeminiError(error);
    return NextResponse.json(mapped.toPayload(), { status: mapped.status });
  }
}
