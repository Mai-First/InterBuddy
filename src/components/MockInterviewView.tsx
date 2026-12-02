"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  Send,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { ErrorBanner } from "@/components/ErrorBanner";
import {
  getServerSessionsSnapshot,
  listSessions,
  subscribeSessions,
  updateSession,
} from "@/lib/storage/sessions";
import {
  ROUND_LABELS,
  type ApiErrorPayload,
  type InterviewFeedback,
  type InterviewSessionRecord,
  type RubricType,
  type TranscriptEntry,
} from "@/lib/types/interview";

const emptySubscribe = () => () => {};

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function createInitialTranscript(
  session: InterviewSessionRecord
): TranscriptEntry[] {
  if (session.transcript && session.transcript.length > 0) {
    return session.transcript;
  }
  const plan = session.plan;
  if (!plan || plan.questions.length === 0) return [];
  const firstQ = plan.questions[0];
  const openingText = plan.persona.openingGreeting.includes(
    firstQ.prompt.slice(0, 24)
  )
    ? plan.persona.openingGreeting
    : `${plan.persona.openingGreeting}\n\n${firstQ.prompt}`;

  return [
    {
      id: "turn-opening",
      role: "interviewer",
      text: openingText,
      timestamp: new Date().toISOString(),
      questionIndex: 0,
      isFollowUp: false,
    },
  ];
}

function deriveProgress(transcript: TranscriptEntry[]): {
  questionIndex: number;
  followUpCount: number;
} {
  let questionIndex = 0;
  let followUpCount = 0;
  for (const entry of transcript) {
    if (entry.role === "interviewer") {
      if (entry.questionIndex > questionIndex) {
        questionIndex = entry.questionIndex;
        followUpCount = 0;
      } else if (entry.isFollowUp) {
        followUpCount += 1;
      }
    }
  }
  return { questionIndex, followUpCount };
}

interface MockInterviewViewProps {
  sessionId: string;
}

export function MockInterviewView({ sessionId }: MockInterviewViewProps) {
  const router = useRouter();
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const allSessions = useSyncExternalStore(
    subscribeSessions,
    listSessions,
    getServerSessionsSnapshot
  );
  const session = allSessions.find((s) => s.id === sessionId) ?? null;

  if (!isClient) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[var(--ink-muted)]">
        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" aria-hidden="true" />
        Preparing your mock interview room...
      </div>
    );
  }

  if (!session || !session.plan) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16">
        <div className="ib-card p-8 text-center space-y-4">
          <h1 className="text-2xl font-bold text-[var(--ink-primary)]">
            Mock interview plan not ready
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            Generate your tailored interview plan from the Research Brief first,
            then start your practice session.
          </p>
          <Link
            href={session ? `/session/${session.id}/brief` : "/"}
            className="ib-btn-primary inline-flex"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            {session ? "Back to Research Brief" : "Start new prep"}
          </Link>
        </div>
      </div>
    );
  }

  return <ActiveTextInterviewRoom key={session.id} session={session} router={router} />;
}

function ActiveTextInterviewRoom({
  session,
  router,
}: {
  session: InterviewSessionRecord;
  router: ReturnType<typeof useRouter>;
}) {
  const plan = session.plan!;
  const initialTranscript = createInitialTranscript(session);
  const initialProgress = deriveProgress(initialTranscript);

  const [transcript, setTranscript] = useState<TranscriptEntry[]>(initialTranscript);
  const [questionIndex, setQuestionIndex] = useState<number>(
    initialProgress.questionIndex
  );
  const [followUpCount, setFollowUpCount] = useState<number>(
    initialProgress.followUpCount
  );
  const [answerDraft, setAnswerDraft] = useState("");
  const [isInterviewerThinking, setIsInterviewerThinking] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [isScoring, setIsScoring] = useState(false);
  const [apiError, setApiError] = useState<ApiErrorPayload | null>(null);
  const [questionElapsedSec, setQuestionElapsedSec] = useState(0);

  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Per-question live timer (pauses when complete or scoring)
  useEffect(() => {
    if (isComplete || isScoring) return;
    const interval = window.setInterval(() => {
      setQuestionElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isComplete, isScoring, questionIndex]);

  // Smoothly keep latest message in view
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript.length, isInterviewerThinking]);

  const currentQuestion = plan.questions[questionIndex];
  const candidateAnswerCount = transcript.filter(
    (t) => t.role === "candidate"
  ).length;

  async function submitAnswer(textToSubmit: string) {
    const trimmed = textToSubmit.trim();
    if (!trimmed || isInterviewerThinking || isComplete) return;

    setApiError(null);
    const candidateTurn: TranscriptEntry = {
      id: `turn-c-${Date.now()}`,
      role: "candidate",
      text: trimmed,
      timestamp: new Date().toISOString(),
      questionIndex,
      durationSeconds: questionElapsedSec,
      inputMethod: "text",
    };

    const nextTranscript = [...transcript, candidateTurn];
    setTranscript(nextTranscript);
    setAnswerDraft("");
    updateSession(session.id, (prev) => ({
      ...prev,
      transcript: nextTranscript,
    }));

    setIsInterviewerThinking(true);
    try {
      const response = await fetch("/api/interview/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intake: session.intake,
          plan,
          transcript: nextTranscript,
          currentQuestionIndex: questionIndex,
          followUpsAskedForCurrentQuestion: followUpCount,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const payload: ApiErrorPayload =
          data && typeof data === "object" && "code" in data && "message" in data
            ? (data as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not get the interviewer's response. Please retry.",
              };
        setApiError(payload);
        setIsInterviewerThinking(false);
        return;
      }

      const result = data as {
        action: "follow_up" | "next_question" | "complete";
        message: string;
        nextQuestionIndex: number;
        nextFollowUpCount: number;
      };

      const interviewerTurn: TranscriptEntry = {
        id: `turn-i-${Date.now()}`,
        role: "interviewer",
        text: result.message,
        timestamp: new Date().toISOString(),
        questionIndex: result.nextQuestionIndex,
        isFollowUp: result.action === "follow_up",
      };

      const updatedTranscript = [...nextTranscript, interviewerTurn];
      setTranscript(updatedTranscript);
      updateSession(session.id, (prev) => ({
        ...prev,
        transcript: updatedTranscript,
      }));

      if (result.action === "next_question") {
        setQuestionIndex(result.nextQuestionIndex);
        setFollowUpCount(0);
        setQuestionElapsedSec(0);
      } else if (result.action === "follow_up") {
        setFollowUpCount(result.nextFollowUpCount);
      } else if (result.action === "complete") {
        setIsComplete(true);
      }
    } catch {
      setApiError({
        code: "UPSTREAM_ERROR",
        message: "Network error while contacting the interviewer.",
      });
    } finally {
      setIsInterviewerThinking(false);
      textareaRef.current?.focus();
    }
  }

  async function handleFinishAndScore() {
    if (candidateAnswerCount === 0) {
      setApiError({
        code: "VALIDATION_ERROR",
        message: "Please answer at least one question before scoring the session.",
      });
      return;
    }

    setApiError(null);
    setIsScoring(true);

    const rubricType: RubricType =
      session.intake.round === "technical" ? "technical" : "behavioral";

    try {
      const response = await fetch("/api/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intake: session.intake,
          brief: session.brief,
          rubricType,
          transcript,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const payload: ApiErrorPayload =
          data && typeof data === "object" && "code" in data && "message" in data
            ? (data as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not score your interview. Please try again.",
              };
        setApiError(payload);
        setIsScoring(false);
        return;
      }

      const feedback = (data as { feedback?: InterviewFeedback })?.feedback;
      if (!feedback) {
        setApiError({
          code: "PARSE_ERROR",
          message: "Received an empty feedback report from the server.",
        });
        setIsScoring(false);
        return;
      }

      updateSession(session.id, (prev) => ({
        ...prev,
        transcript,
        feedback,
        completedAt: new Date().toISOString(),
      }));

      router.push(`/session/${session.id}/feedback`);
    } catch {
      setApiError({
        code: "UPSTREAM_ERROR",
        message: "Network error while scoring your interview.",
      });
      setIsScoring(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submitAnswer(answerDraft);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void submitAnswer(answerDraft);
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 sm:pt-10 pb-12 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href={`/session/${session.id}/brief`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Research Brief
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--ink-primary)]">
            {session.intake.company}: {ROUND_LABELS[session.intake.round]} Mock
          </h1>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <div
            id="interview-question-timer"
            aria-label={`Current question elapsed time ${formatTimer(questionElapsedSec)}`}
            className="inline-flex items-center gap-1.5 font-mono text-xs font-medium bg-white border border-[var(--border-hairline)] px-3 py-1.5 rounded-lg text-[var(--ink-primary)]"
          >
            <Clock className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            {formatTimer(questionElapsedSec)}
          </div>

          <button
            id="end-and-score-button"
            type="button"
            onClick={() => void handleFinishAndScore()}
            disabled={isScoring || isInterviewerThinking}
            className="ib-btn-secondary"
          >
            {isScoring ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                Scoring...
              </>
            ) : (
              <>
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                End &amp; Score
              </>
            )}
          </button>
        </div>
      </div>

      {/* Interviewer Persona & Progress Strip */}
      <div className="ib-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-primary)] inline-flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--ink-primary)] truncate">
              {plan.persona.name}{" "}
              <span className="font-normal text-[var(--ink-secondary)]">
                · {plan.persona.roleTitle}
              </span>
            </p>
            <p className="text-xs text-[var(--ink-muted)] truncate">
              {plan.persona.tone} · {plan.persona.pacing}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            id="interview-progress-pill"
            className="text-xs font-semibold bg-[var(--accent-soft)] text-[var(--accent-primary)] border border-[var(--accent-border)] px-3 py-1 rounded-full"
          >
            Question {questionIndex + 1} of {plan.questions.length}
          </span>
          {currentQuestion && (
            <span className="hidden md:inline-block text-xs text-[var(--ink-muted)] bg-[var(--bg-subtle)] px-2.5 py-1 rounded-full">
              {currentQuestion.category}
            </span>
          )}
        </div>
      </div>

      {!session.brief && (
        <div
          id="research-skipped-notice"
          role="status"
          className="rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] px-4 py-3 text-xs sm:text-sm text-[var(--amber-ink)]"
        >
          <strong className="font-semibold">No company research used:</strong>{" "}
          Questions are general for this role and round (plus any intake details
          you provided), not sourced from public {session.intake.company}{" "}
          reports.
        </div>
      )}

      {apiError && (
        <ErrorBanner
          error={apiError}
          onRetry={
            isComplete ? () => void handleFinishAndScore() : undefined
          }
          retryDisabled={isScoring || isInterviewerThinking}
        />
      )}

      {/* Live Transcript */}
      <section
        id="interview-transcript"
        aria-label="Live interview transcript"
        role="log"
        aria-live="polite"
        className="ib-card p-5 sm:p-6 space-y-5 min-h-[360px] max-h-[540px] overflow-y-auto"
      >
        {transcript.map((entry) => {
          const isInterviewer = entry.role === "interviewer";
          return (
            <div
              key={entry.id}
              className={`flex flex-col ${
                isInterviewer ? "items-start" : "items-end"
              }`}
            >
              <div className="flex items-center gap-2 mb-1 text-[11px] text-[var(--ink-muted)]">
                <span className="font-semibold text-[var(--ink-secondary)]">
                  {isInterviewer ? plan.persona.name : "You"}
                </span>
                {isInterviewer && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--ink-muted)]">
                    {entry.isFollowUp
                      ? `Q${entry.questionIndex + 1} follow-up`
                      : `Question ${entry.questionIndex + 1}`}
                  </span>
                )}
                {!isInterviewer && entry.durationSeconds !== undefined && (
                  <span className="font-mono">
                    {formatTimer(entry.durationSeconds)}
                  </span>
                )}
              </div>

              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                  isInterviewer
                    ? "bg-[var(--bg-subtle)] text-[var(--ink-primary)] rounded-tl-sm"
                    : "bg-[var(--accent-primary)] text-white rounded-tr-sm"
                }`}
              >
                {entry.text}
              </div>
            </div>
          );
        })}

        {isInterviewerThinking && (
          <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{plan.persona.name} is thinking about your answer...</span>
          </div>
        )}
        <div ref={transcriptEndRef} />
      </section>

      {/* Response Composer or Session Complete Banner */}
      {isComplete ? (
        <section
          id="interview-complete-card"
          className="ib-card p-6 bg-[var(--accent-soft)]/60 border-[var(--accent-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2
              className="w-5 h-5 text-[var(--accent-primary)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-base font-semibold text-[var(--ink-primary)]">
                Interview complete
              </h2>
              <p className="text-sm text-[var(--ink-secondary)]">
                Ready to review your 1–4 rubric scores, verbatim transcript
                evidence, top 3 improvements, and grounded answer rewrite?
              </p>
            </div>
          </div>

          <button
            id="generate-feedback-button"
            type="button"
            onClick={() => void handleFinishAndScore()}
            disabled={isScoring}
            className="ib-btn-primary shrink-0"
          >
            {isScoring ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Evaluating transcript...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                Score My Interview
              </>
            )}
          </button>
        </section>
      ) : (
        <form
          id="interview-answer-form"
          onSubmit={handleFormSubmit}
          className="ib-card p-4 sm:p-5 space-y-3"
        >
          <label
            htmlFor="interview-answer-input"
            className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
          >
            Your answer
          </label>
          <textarea
            ref={textareaRef}
            id="interview-answer-input"
            rows={4}
            placeholder="Type your response as you would speak it in a real interview... (Ctrl/Cmd + Enter to submit)"
            value={answerDraft}
            onChange={(e) => setAnswerDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isInterviewerThinking || isScoring}
            className="ib-input resize-y"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--ink-muted)]">
              {followUpCount === 0
                ? "The interviewer will listen and ask 1–2 follow-ups based on your specifics."
                : `Follow-up ${followUpCount} of up to 2 on Question ${questionIndex + 1}.`}
            </span>
            <button
              id="interview-send-button"
              type="submit"
              disabled={
                !answerDraft.trim() || isInterviewerThinking || isScoring
              }
              className="ib-btn-primary shrink-0"
            >
              {isInterviewerThinking ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Sending...
                </>
              ) : (
                <>
                  Send Answer
                  <Send className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
