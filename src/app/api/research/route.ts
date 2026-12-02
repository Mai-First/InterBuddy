import { NextResponse } from "next/server";
import { z } from "zod";
import {
  extractJsonString,
  GeminiServiceError,
  generateContentWithFallback,
  getGeminiClient,
  mapGeminiError,
} from "@/lib/gemini/client";
import {
  extractGroundingMetadata,
  verifyAndAssembleBrief,
} from "@/lib/gemini/grounding";
import { enforceGeminiRateLimit } from "@/lib/rate-limit/gemini";
import { buildSampleResearchBrief } from "@/lib/sample/data";
import { isSampleModeEnabled } from "@/lib/sample/mode";
import { sanitizeAiOutput } from "@/lib/text/sanitize";
import {
  IntakeSchema,
  LEVEL_LABELS,
  ROUND_LABELS,
  SOURCE_COVERAGE_LEVELS,
  type ApiErrorPayload,
  type ResearchBrief,
} from "@/lib/types/interview";
import {
  BRIEF_STRUCTURING_SYSTEM_INSTRUCTION,
  buildBriefStructuringPrompt,
  buildGroundedResearchPrompt,
  RESEARCH_SYSTEM_INSTRUCTION,
} from "@/prompts/research-brief";

const RawClaimSchema = z.object({
  claim: z.string(),
  sourceIds: z.array(z.number().int().nonnegative()).default([]),
});

const RawChecklistSchema = z.object({
  task: z.string(),
  rationale: z.string().default(""),
  sourceIds: z.array(z.number().int().nonnegative()).default([]),
  tailoredFromIntake: z.boolean().optional(),
});

const RawBriefDraftSchema = z.object({
  sourceCoverage: z.enum(SOURCE_COVERAGE_LEVELS).default("limited"),
  coverageNote: z.string().default(""),
  summary: z.string().default(""),
  formatAndLength: z.array(RawClaimSchema).default([]),
  commonQuestionTypes: z.array(RawClaimSchema).default([]),
  whatInterviewersValue: z.array(RawClaimSchema).default([]),
  commonMistakes: z.array(RawClaimSchema).default([]),
  prepChecklist: z.array(RawChecklistSchema).default([]),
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

    const parsedIntake = IntakeSchema.safeParse(body);
    if (!parsedIntake.success) {
      const firstIssue = parsedIntake.error.issues[0];
      const payload: ApiErrorPayload = {
        code: "VALIDATION_ERROR",
        message: firstIssue?.message || "Please check the required intake fields.",
        details: parsedIntake.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      };
      return NextResponse.json(payload, { status: 400 });
    }

    const intake = parsedIntake.data;

    if (isSampleModeEnabled()) {
      return NextResponse.json(
        { brief: buildSampleResearchBrief(intake) },
        { status: 200 }
      );
    }

    const rateLimited = enforceGeminiRateLimit(request);
    if (rateLimited) return rateLimited;

    const ai = getGeminiClient();

    // Pass 1: Grounded Google Search research (never scrapes sites directly)
    let searchResponse;
    try {
      const pass1 = await generateContentWithFallback(ai, "research", {
        contents: buildGroundedResearchPrompt(intake),
        config: {
          systemInstruction: RESEARCH_SYSTEM_INSTRUCTION,
          tools: [{ googleSearch: {} }],
          temperature: 0.2,
        },
      });
      searchResponse = pass1.response;
    } catch (searchError) {
      const mappedSearch = mapGeminiError(searchError);
      if (mappedSearch.code === "RATE_LIMITED") {
        throw new GeminiServiceError({
          code: "SEARCH_QUOTA_EXCEEDED",
          status: 429,
          message:
            "Google Search research is unavailable on this API key's current quota. Building a cited Research Brief requires Google Search grounding quota (available with billing enabled on your Gemini API plan or after a quota reset). You can skip research below and still practice right away using your intake details.",
          details: mappedSearch.details,
        });
      }
      throw mappedSearch;
    }

    const researchText = searchResponse.text?.trim() ?? "";
    const groundingMetadata =
      searchResponse.candidates?.[0]?.groundingMetadata;
    const grounding = extractGroundingMetadata(
      groundingMetadata,
      intake.company
    );

    // If Google Search returned zero verifiable public sources, state that plainly
    // rather than inventing any company-specific claims.
    if (grounding.sources.length === 0) {
      const emptyBrief: ResearchBrief = {
        generatedAt: new Date().toISOString(),
        sourceCoverage: "none",
        coverageNote: `Google Search did not return verifiable public sources specifically describing ${intake.company}'s ${ROUND_LABELS[intake.round]} interview for ${intake.roleTitle} (${LEVEL_LABELS[intake.level]}). Rather than guessing, we've left unverified sections empty. You can retry with a broader role title (e.g., "Software Engineer") or still proceed to practice using your job description and resume.`,
        summary: `No verifiable public interview reports or official prep pages were returned for ${intake.company}: ${intake.roleTitle} (${ROUND_LABELS[intake.round]}).`,
        formatAndLength: [],
        commonQuestionTypes: [],
        whatInterviewersValue: [],
        commonMistakes: [],
        prepChecklist: buildFallbackIntakeChecklist(intake),
        sources: [],
        searchQueries: grounding.searchQueries,
      };
      return NextResponse.json({ brief: sanitizeAiOutput(emptyBrief) }, { status: 200 });
    }

    // Pass 2: Structure verified findings into strict JSON mapped ONLY to verified source IDs
    const { response: structuredResponse } = await generateContentWithFallback(
      ai,
      "research",
      {
        contents: buildBriefStructuringPrompt({
          intake,
          researchText,
          sources: grounding.sources,
          attributedSegments: grounding.attributedSegments,
        }),
        config: {
          systemInstruction: BRIEF_STRUCTURING_SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          temperature: 0.1,
        },
      }
    );

    const rawJsonText = structuredResponse.text?.trim();
    if (!rawJsonText) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message: "The model returned an empty brief. Please try again.",
      });
    }

    let parsedDraftJson: unknown;
    try {
      parsedDraftJson = JSON.parse(extractJsonString(rawJsonText));
    } catch {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message:
          "We could not parse the structured interview brief from Gemini. Please try generating again.",
      });
    }

    const validatedDraft = RawBriefDraftSchema.safeParse(parsedDraftJson);
    if (!validatedDraft.success) {
      throw new GeminiServiceError({
        code: "PARSE_ERROR",
        status: 502,
        message:
          "The generated interview brief was missing expected fields. Please try again.",
        details: validatedDraft.error.issues.map((i) => i.message).join("; "),
      });
    }

    const brief = sanitizeAiOutput(
      verifyAndAssembleBrief(validatedDraft.data, grounding)
    );
    return NextResponse.json({ brief }, { status: 200 });
  } catch (error) {
    const mapped = mapGeminiError(error);
    return NextResponse.json(mapped.toPayload(), { status: mapped.status });
  }
}

function buildFallbackIntakeChecklist(
  intake: z.infer<typeof IntakeSchema>
): ResearchBrief["prepChecklist"] {
  const items: ResearchBrief["prepChecklist"] = [];
  if (intake.jobDescription) {
    items.push({
      id: "prep-jd",
      task: "Map 3 concrete past examples directly to the top skills in the job description",
      rationale:
        "No public company-specific prep sources were found, so the job description is your strongest signal of role expectations.",
      sourceIds: [],
      tailoredFromIntake: true,
    });
  }
  if (intake.resume) {
    items.push({
      id: "prep-resume",
      task: "Prepare a 60-second walkthrough of your top 2 resume projects including trade-offs and outcomes",
      rationale:
        "Deep-dive follow-ups on your resume are standard across interviews regardless of company.",
      sourceIds: [],
      tailoredFromIntake: true,
    });
  }
  if (intake.nervousAbout) {
    items.push({
      id: "prep-nerves",
      task: `Rehearse addressing your top concern: "${intake.nervousAbout.slice(0, 100)}"`,
      rationale: "Targeted practice on your biggest worry reduces interview-day friction.",
      sourceIds: [],
      tailoredFromIntake: true,
    });
  }
  if (intake.focusAreas) {
    items.push({
      id: "prep-focus",
      task: `Drill your chosen focus areas: ${intake.focusAreas.slice(0, 120)}`,
      rationale: "Aligns practice directly with the areas you flagged during intake.",
      sourceIds: [],
      tailoredFromIntake: true,
    });
  }
  if (items.length === 0) {
    items.push({
      id: "prep-recruiter",
      task: `Email your ${intake.company} recruiter to confirm the exact format, duration, and interviewer focus for your ${ROUND_LABELS[intake.round]} round`,
      rationale:
        "When public reports are scarce, asking the recruiter directly is the most reliable way to prepare.",
      sourceIds: [],
      tailoredFromIntake: true,
    });
  }
  return items;
}
