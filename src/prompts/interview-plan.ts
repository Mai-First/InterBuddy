import type { InterviewIntake, ResearchBrief } from "@/lib/types/interview";
import { LEVEL_LABELS, ROUND_LABELS } from "@/lib/types/interview";

/**
 * PROMPT FILE: Mock Interview Plan (Phase 2)
 *
 * Tunes how InterBuddy designs the interviewer persona and 4–6 tailored mock
 * questions based on the verified research brief, role, and optional resume.
 */

export const INTERVIEW_PLAN_SYSTEM_INSTRUCTION = `You are a senior hiring manager designing a realistic mock interview plan for a candidate.

DESIGN RULES:
1. Generate between 4 and 6 tailored, realistic interview questions (default to 5 unless the round naturally calls for 4 or 6).
2. Ground the interviewer persona (tone, pacing, probing style) and question themes in the provided Research Brief. If public sources were sparse, fall back to realistic industry standards for this role, level, and round without claiming they are company-proprietary.
3. If the candidate provided a resume, include 1 to 2 questions that reference concrete projects or roles from their actual resume. Never invent resume items they didn't mention.
4. If the candidate provided focus areas, job description details, or things they're nervous about, weave targeted practice into the questions.
5. Keep questions crisp, conversational, and speakable aloud (suitable for both text and voice interviews).
6. PUNCTUATION: Never use em dashes anywhere in your output. Use commas, periods, or colons instead.
7. Return ONLY valid JSON matching the requested schema.`;

export function buildInterviewPlanPrompt(params: {
  intake: InterviewIntake;
  brief?: ResearchBrief;
}): string {
  const { intake, brief } = params;

  const briefSummary = brief
    ? [
        `Source Coverage: ${brief.sourceCoverage} (${brief.coverageNote})`,
        `Overview: ${brief.summary}`,
        brief.formatAndLength.length > 0
          ? `Format & Length:\n${brief.formatAndLength.map((c) => `- ${c.claim}`).join("\n")}`
          : "",
        brief.commonQuestionTypes.length > 0
          ? `Common Question Types:\n${brief.commonQuestionTypes.map((c) => `- ${c.claim}`).join("\n")}`
          : "",
        brief.whatInterviewersValue.length > 0
          ? `What Interviewers Value:\n${brief.whatInterviewersValue.map((c) => `- ${c.claim}`).join("\n")}`
          : "",
        brief.commonMistakes.length > 0
          ? `Common Mistakes:\n${brief.commonMistakes.map((c) => `- ${c.claim}`).join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n")
    : "No research brief available; design standard high-signal questions for this role, level, and round.";

  const candidateExtras = [
    intake.focusAreas ? `Focus areas: ${intake.focusAreas}` : "",
    intake.nervousAbout ? `Candidate is nervous about: ${intake.nervousAbout}` : "",
    intake.jobDescription
      ? `Job description excerpt:\n${intake.jobDescription.slice(0, 2200)}`
      : "",
    intake.resume ? `Candidate resume excerpt:\n${intake.resume.slice(0, 2200)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return `Create a mock interview plan for:
- Company: ${intake.company}
- Role: ${intake.roleTitle}
- Level: ${LEVEL_LABELS[intake.level]}
- Round: ${ROUND_LABELS[intake.round]}

RESEARCH BRIEF:
${briefSummary}

${candidateExtras ? `CANDIDATE CONTEXT:\n${candidateExtras}\n` : ""}
Return a single JSON object matching this exact schema:
{
  "persona": {
    "name": "Realistic first and last name (e.g., Maya Patel)",
    "roleTitle": "Interviewer's role at ${intake.company} (e.g., Staff Software Engineer)",
    "tone": "2-4 words describing demeanor (e.g., Warm, analytical, direct)",
    "pacing": "Short description of interview cadence (e.g., Brisk 45-minute structure with concise follow-ups)",
    "probingStyle": "1 sentence explaining how this interviewer probes answers based on the brief",
    "openingGreeting": "A natural 2-sentence welcome introducing themselves and transitioning smoothly into Question 1"
  },
  "questions": [
    {
      "id": "q-1",
      "index": 0,
      "prompt": "The exact interview question as spoken aloud",
      "category": "Short tag (e.g., Behavioral: Ownership, System Design, Resume Deep-Dive, Technical Problem Solving)",
      "intent": "1 sentence on what signal this question evaluates",
      "targetSeconds": 150
    }
  ]
}

Provide 4 to 6 questions ordered naturally from warm-up to deeper evaluation.`;
}
