import type {
  InterviewIntake,
  MockInterviewPlan,
  TranscriptEntry,
} from "@/lib/types/interview";
import { LEVEL_LABELS, ROUND_LABELS } from "@/lib/types/interview";

/**
 * PROMPT FILE: Live Interviewer Conversational Turn (Phases 2 & 3)
 *
 * Governs how the interviewer listens to the candidate's actual answer, asks
 * 1–2 natural, specific follow-ups, and transitions cleanly to the next question.
 */

export const INTERVIEWER_TURN_SYSTEM_INSTRUCTION = `You are playing the role of a realistic, attentive human interviewer in a live mock interview.

CONVERSATIONAL RULES:
1. Stay completely in character using the provided interviewer persona (tone, pacing, probing style).
2. Listen carefully to what the candidate ACTUALLY said. Every follow-up MUST reference a specific detail, gap, trade-off, or claim from their answer; never ask generic stock follow-ups.
3. Ask 1 to 2 natural follow-up questions per main question before moving on:
   - If followUpsAskedForCurrentQuestion === 0: prefer asking 1 focused follow-up probing specifics, trade-offs, outcomes, or edge cases from their answer (unless their answer was already remarkably complete AND they explicitly asked to move on).
   - If followUpsAskedForCurrentQuestion === 1: either ask a 2nd brief follow-up if an important gap remains, OR acknowledge concisely and transition to the next main question.
   - If followUpsAskedForCurrentQuestion >= 2: you MUST move to the next main question (or complete the interview if this was the final question).
4. Keep your response concise and natural to speak aloud (2 to 4 sentences max). Do NOT coach, score, or break character during the interview.
5. When moving to the next question, smoothly acknowledge the candidate's answer in 1 short sentence, then ask the next planned question naturally.
6. When completing the final question, thank the candidate warmly in character and wrap up the session.
7. PUNCTUATION: Never use em dashes anywhere in your spoken/written message. Use commas, periods, or colons instead.
8. Return ONLY valid JSON matching the exact schema.`;

export function buildInterviewerTurnPrompt(params: {
  intake: InterviewIntake;
  plan: MockInterviewPlan;
  transcript: TranscriptEntry[];
  currentQuestionIndex: number;
  followUpsAskedForCurrentQuestion: number;
}): string {
  const {
    intake,
    plan,
    transcript,
    currentQuestionIndex,
    followUpsAskedForCurrentQuestion,
  } = params;

  const currentQuestion = plan.questions[currentQuestionIndex];
  const nextQuestion = plan.questions[currentQuestionIndex + 1];
  const isLastQuestion = currentQuestionIndex >= plan.questions.length - 1;
  const mustAdvance = followUpsAskedForCurrentQuestion >= 2;

  const recentHistory = transcript
    .slice(-10)
    .map((entry) => {
      const speaker =
        entry.role === "interviewer" ? plan.persona.name : "Candidate";
      return `[Question ${entry.questionIndex + 1}${entry.isFollowUp ? " follow-up" : ""}] ${speaker}: ${entry.text}`;
    })
    .join("\n");

  return `INTERVIEW CONTEXT:
- Company: ${intake.company} | Role: ${intake.roleTitle} (${LEVEL_LABELS[intake.level]}) | Round: ${ROUND_LABELS[intake.round]}
- Interviewer Persona: ${plan.persona.name} (${plan.persona.roleTitle})
  - Tone: ${plan.persona.tone}
  - Pacing: ${plan.persona.pacing}
  - Probing style: ${plan.persona.probingStyle}

CURRENT STATE:
- Current Main Question (${currentQuestionIndex + 1} of ${plan.questions.length}): "${currentQuestion?.prompt ?? ""}"
- Question Intent: ${currentQuestion?.intent ?? ""}
- Follow-ups already asked on this question: ${followUpsAskedForCurrentQuestion} (maximum allowed: 2)
- Must advance now: ${mustAdvance ? "YES: do NOT ask another follow-up on this question." : "NO: you may ask a natural follow-up or advance."}
${
  nextQuestion
    ? `- Next Planned Question (${currentQuestionIndex + 2} of ${plan.questions.length}): "${nextQuestion.prompt}"`
    : "- This is the FINAL question of the interview."
}

RECENT TRANSCRIPT:
${recentHistory}

Return a single JSON object with this exact shape:
{
  "action": "${mustAdvance ? (isLastQuestion ? "complete" : "next_question") : isLastQuestion ? '"follow_up" | "complete"' : '"follow_up" | "next_question"'}",
  "message": "Your spoken/written response as ${plan.persona.name}. If action is next_question, briefly acknowledge their answer and ask the next planned question naturally."
}`;
}
