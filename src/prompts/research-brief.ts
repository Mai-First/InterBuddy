import type { GroundedSource, InterviewIntake } from "@/lib/types/interview";
import { LEVEL_LABELS, ROUND_LABELS } from "@/lib/types/interview";

/**
 * PROMPT FILE: Research Brief (Phase 1)
 *
 * Edit these prompts to tune how InterBuddy researches companies and synthesizes
 * public interview information. Every factual claim is strictly cross-checked
 * on the server against Google Search grounding metadata before rendering.
 */

export const RESEARCH_SYSTEM_INSTRUCTION = `You are an honest, meticulous career research analyst preparing an Interview Brief for a job candidate.

STRICT FACTUAL INTEGRITY RULES:
1. Rely ONLY on information returned by Google Search grounding. Do NOT fill gaps from memory or general assumptions.
2. NEVER invent statistics, acceptance/pass rates, exact question leaks attributed to a company, interview lengths, or direct quotes.
3. Explicitly distinguish between official company prep/careers guidance and candidate self-reports (e.g., Reddit, Glassdoor, personal blogs).
4. If public information for this exact company, role, level, or round is sparse, outdated, or conflicting across candidates, state that plainly.
5. If a topic (e.g., common mistakes or exact round length) cannot be verified from search results, explicitly say it was not found in public sources rather than guessing.
6. PUNCTUATION: Never use em dashes in your writing. Use commas, periods, colons, or parentheses instead.`;

/**
 * Pass 1 prompt: runs with Google Search grounding enabled (`tools: [{ googleSearch: {} }]`).
 */
export function buildGroundedResearchPrompt(intake: InterviewIntake): string {
  const levelLabel = LEVEL_LABELS[intake.level];
  const roundLabel = ROUND_LABELS[intake.round];

  const optionalContext: string[] = [];
  if (intake.focusAreas) {
    optionalContext.push(`Candidate focus areas: ${intake.focusAreas}`);
  }
  if (intake.nervousAbout) {
    optionalContext.push(`Candidate concerns: ${intake.nervousAbout}`);
  }
  if (intake.jobDescription) {
    optionalContext.push(
      `Job description excerpt (for context on role skills only, not a public source):\n${intake.jobDescription.slice(0, 2500)}`
    );
  }

  return `Research what the following upcoming interview is actually like using Google Search:

- Company: ${intake.company}
- Role Title: ${intake.roleTitle}
- Level: ${levelLabel}
- Interview Round: ${roundLabel}
- Target Interview Date: ${intake.interviewDate}
${optionalContext.length > 0 ? `\nAdditional Candidate Context:\n${optionalContext.join("\n")}\n` : ""}
SEARCH TARGETS (use Google Search queries across these public source categories):
1. Official ${intake.company} careers, hiring process, and interview prep pages or engineering blogs.
2. Recent Reddit candidate discussions (e.g., r/cscareerquestions, r/csMajors, or ${intake.company}-related subreddits) for ${intake.roleTitle} (${levelLabel}) ${roundLabel} interviews.
3. Public blog posts, engineering write-ups, and candidate interview retrospectives.

Write a thorough, strictly sourced research summary covering:
1. Source Coverage & Conflicts: How strong or sparse are public sources for this exact company/role/round? Do candidate reports conflict with each other or with official guidance?
2. Typical Format & Length: Reported duration, structure, tooling, or interviewer setup.
3. Common Question Types: Categories/themes of questions reported for this round (never invent specific leaked prompts).
4. What Interviewers Reportedly Value: Evaluation signals, leadership principles, engineering habits, or rubric themes mentioned in official guides or candidate write-ups.
5. Common Mistakes: Pitfalls or reasons candidates report struggling in this round.

Remember: if any section has no verifiable public evidence, state clearly that public sources did not cover it. Never use em dashes.`;
}

export const BRIEF_STRUCTURING_SYSTEM_INSTRUCTION = `You convert a grounded interview research synthesis and its verified source ledger into a clean JSON Interview Brief.

CRITICAL GROUNDING RULES:
1. You may ONLY cite source IDs that exist in the provided VERIFIED SOURCES list.
2. Every single entry in formatAndLength, commonQuestionTypes, whatInterviewersValue, and commonMistakes MUST be directly supported by the research notes and include at least one valid integer ID from VERIFIED SOURCES in "sourceIds".
3. NEVER invent claims, statistics, pass rates, company-specific questions, or quotes that do not appear in the research notes.
4. If the research notes do not support claims for a section, return an empty array [] for that section rather than fabricating generic advice.
5. Keep each claim concise (1-2 clear sentences), factual, and carefully hedged when based on candidate reports (e.g., "Candidates on Reddit report..." vs "Official careers guidance states...").
6. For "prepChecklist", produce 4 to 6 concrete, actionable preparation steps tailored to the verified brief and the candidate's intake context (role, focus areas, nerves, JD/resume if provided). If a checklist step is driven by the candidate's own intake rather than a public source, set "tailoredFromIntake": true and "sourceIds": [].
7. PUNCTUATION: Never use em dashes anywhere in the JSON text values. Use commas, periods, colons, or parentheses instead.
8. Return ONLY valid JSON matching the exact schema requested, with no markdown prose outside the JSON.`;

/**
 * Pass 2 prompt: converts the verified Pass 1 synthesis + indexed sources into strict JSON.
 */
export function buildBriefStructuringPrompt(params: {
  intake: InterviewIntake;
  researchText: string;
  sources: GroundedSource[];
  attributedSegments: Array<{ text: string; sourceIds: number[] }>;
}): string {
  const { intake, researchText, sources, attributedSegments } = params;

  const sourceLedger = sources
    .map(
      (s) =>
        `[${s.id}] "${s.title}" (${s.domain}), classification: ${s.sourceType}`
    )
    .join("\n");

  const attributionLedger =
    attributedSegments.length > 0
      ? attributedSegments
          .slice(0, 45)
          .map((seg) => `- [sources: ${seg.sourceIds.join(", ")}] ${seg.text}`)
          .join("\n")
      : "(No fine-grained segment mappings returned; map claims carefully to the verified sources above.)";

  const candidateProfile: string[] = [
    `Company: ${intake.company}`,
    `Role: ${intake.roleTitle} (${LEVEL_LABELS[intake.level]})`,
    `Round: ${ROUND_LABELS[intake.round]}`,
    `Interview Date: ${intake.interviewDate}`,
  ];
  if (intake.focusAreas) candidateProfile.push(`Focus areas: ${intake.focusAreas}`);
  if (intake.nervousAbout)
    candidateProfile.push(`Nervous about: ${intake.nervousAbout}`);
  if (intake.jobDescription)
    candidateProfile.push(
      `Job description snippet: ${intake.jobDescription.slice(0, 1500)}`
    );
  if (intake.resume)
    candidateProfile.push(`Resume snippet: ${intake.resume.slice(0, 1500)}`);

  return `CANDIDATE INTAKE:
${candidateProfile.join("\n")}

VERIFIED SOURCES (ONLY use IDs from this list):
${sourceLedger}

VERIFIED SEGMENT ATTRIBUTIONS FROM GOOGLE SEARCH:
${attributionLedger}

GROUNDED RESEARCH NOTES:
${researchText}

Return a single JSON object with this exact shape:
{
  "sourceCoverage": "strong" | "limited" | "conflicting" | "none",
  "coverageNote": "Plain-English note explaining how much public info was found, whether official docs exist, and any conflicts across candidate reports.",
  "summary": "2-3 sentence honest overview of what to expect based ONLY on the verified sources.",
  "formatAndLength": [
    { "claim": "...", "sourceIds": [0] }
  ],
  "commonQuestionTypes": [
    { "claim": "...", "sourceIds": [1] }
  ],
  "whatInterviewersValue": [
    { "claim": "...", "sourceIds": [0, 2] }
  ],
  "commonMistakes": [
    { "claim": "...", "sourceIds": [2] }
  ],
  "prepChecklist": [
    {
      "task": "Concrete action item",
      "rationale": "Why this matters for this specific interview",
      "sourceIds": [0],
      "tailoredFromIntake": false
    }
  ]
}`;
}
