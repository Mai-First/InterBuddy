"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Flag,
  Keyboard,
  Loader2,
  MessageSquareText,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  Square,
  UserCheck,
  Volume2,
  VolumeX,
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
import {
  createVoiceProvider,
  SUPPORTED_STT_BROWSERS_NOTE,
  type VoiceCapabilities,
  type VoiceErrorCode,
  type VoiceLifecycleState,
  type VoiceOption,
  type VoiceProvider,
} from "@/lib/voice";

const emptySubscribe = () => () => {};

const SPEECH_RATE_OPTIONS = [
  { value: 0.85, label: "0.85x" },
  { value: 1.0, label: "1.0x" },
  { value: 1.15, label: "1.15x" },
  { value: 1.25, label: "1.25x" },
] as const;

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
  const searchParams = useSearchParams();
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

  const modeParam = searchParams.get("mode");
  const initialMode: "text" | "voice" =
    modeParam === "voice"
      ? "voice"
      : modeParam === "text"
        ? "text"
        : session.selectedMode === "voice"
          ? "voice"
          : "text";

  return (
    <ActiveInterviewRoom
      key={session.id}
      session={session}
      initialMode={initialMode}
      router={router}
    />
  );
}

function ActiveInterviewRoom({
  session,
  initialMode,
  router,
}: {
  session: InterviewSessionRecord;
  initialMode: "text" | "voice";
  router: ReturnType<typeof useRouter>;
}) {
  const plan = session.plan!;
  const initialTranscript = createInitialTranscript(session);
  const initialProgress = deriveProgress(initialTranscript);

  const [activeMode, setActiveMode] = useState<"text" | "voice">(initialMode);
  const [transcript, setTranscript] =
    useState<TranscriptEntry[]>(initialTranscript);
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

  // Voice Mode state (managed exclusively via VoiceProvider interface)
  const [voiceCapabilities, setVoiceCapabilities] =
    useState<VoiceCapabilities>({
      ttsSupported: true,
      sttSupported: true,
      micPermission: "unknown",
      supportedBrowsersNote: SUPPORTED_STT_BROWSERS_NOTE,
    });
  const [voiceState, setVoiceState] = useState<VoiceLifecycleState>("idle");
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>("");
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [captionState, setCaptionState] = useState<{
    text: string;
    spokenCharIndex: number;
    speaking: boolean;
  }>(() => ({
    text: initialTranscript[initialTranscript.length - 1]?.text ?? "",
    spokenCharIndex: 0,
    speaking: false,
  }));
  const [voiceFinalText, setVoiceFinalText] = useState("");
  const [voiceInterimText, setVoiceInterimText] = useState("");
  const [voiceError, setVoiceError] = useState<{
    code: VoiceErrorCode;
    message: string;
  } | null>(null);
  const [preferTextFallback, setPreferTextFallback] = useState(false);

  const voiceProviderRef = useRef<VoiceProvider | null>(null);
  const isMutedRef = useRef(isMuted);
  const speechRateRef = useRef(speechRate);
  const selectedVoiceIdRef = useRef(selectedVoiceId);
  const lastSpokenTurnIdRef = useRef<string | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    speechRateRef.current = speechRate;
  }, [speechRate]);

  useEffect(() => {
    selectedVoiceIdRef.current = selectedVoiceId;
  }, [selectedVoiceId]);

  // Mount / dispose the VoiceProvider when activeMode === "voice"
  useEffect(() => {
    if (activeMode !== "voice") {
      voiceProviderRef.current?.dispose();
      voiceProviderRef.current = null;
      return;
    }

    const provider = createVoiceProvider();
    voiceProviderRef.current = provider;

    const unsubscribe = provider.onEvent((event) => {
      if (event.type === "state") {
        setVoiceState(event.state);
      } else if (event.type === "caption") {
        setCaptionState({
          text: event.text,
          spokenCharIndex: event.spokenCharIndex,
          speaking: event.speaking,
        });
      } else if (event.type === "transcript") {
        setVoiceFinalText(event.finalText);
        setVoiceInterimText(event.interimText);
        if (event.combinedText.trim()) {
          setVoiceError((prev) => (prev?.code === "no_speech" ? null : prev));
        }
      } else if (event.type === "voices") {
        setVoices(event.voices);
      } else if (event.type === "error") {
        setVoiceError({ code: event.code, message: event.message });
        if (
          event.code === "mic_denied" ||
          event.code === "stt_unsupported" ||
          event.code === "audio_capture"
        ) {
          setVoiceCapabilities(provider.getCapabilitiesSync());
        }
      }
    });

    let cancelled = false;
    void provider.getCapabilities().then((caps) => {
      if (cancelled) return;
      setVoiceCapabilities(caps);
      setVoices(provider.getVoices());
    });

    return () => {
      cancelled = true;
      unsubscribe();
      provider.dispose();
      voiceProviderRef.current = null;
    };
  }, [activeMode]);

  const latestInterviewerEntry = [...transcript]
    .reverse()
    .find((entry) => entry.role === "interviewer");

  // Auto-speak each new interviewer turn in Voice Mode (unless muted)
  useEffect(() => {
    if (activeMode !== "voice" || !latestInterviewerEntry) return;
    if (lastSpokenTurnIdRef.current === latestInterviewerEntry.id) return;
    lastSpokenTurnIdRef.current = latestInterviewerEntry.id;

    const turnText = latestInterviewerEntry.text;
    const timer = window.setTimeout(() => {
      setCaptionState({
        text: turnText,
        spokenCharIndex: 0,
        speaking: false,
      });
      const provider = voiceProviderRef.current;
      if (provider && !isMutedRef.current) {
        void provider.speak(turnText, {
          rate: speechRateRef.current,
          voiceId: selectedVoiceIdRef.current || undefined,
        });
      }
    }, 60);

    return () => window.clearTimeout(timer);
  }, [activeMode, latestInterviewerEntry]);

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

  const combinedVoiceAnswer = [voiceFinalText.trim(), voiceInterimText.trim()]
    .filter(Boolean)
    .join(" ");

  const sttUnavailableOrDenied =
    !voiceCapabilities.sttSupported ||
    voiceError?.code === "mic_denied" ||
    voiceError?.code === "stt_unsupported" ||
    voiceError?.code === "audio_capture";

  const showTextFallbackInVoice =
    activeMode === "voice" && (sttUnavailableOrDenied || preferTextFallback);

  function handleModeSwitch(nextMode: "text" | "voice") {
    if (nextMode === activeMode) return;
    if (nextMode === "text") {
      voiceProviderRef.current?.stopSpeaking();
      voiceProviderRef.current?.stopListening();
      if (combinedVoiceAnswer && !answerDraft.trim()) {
        setAnswerDraft(combinedVoiceAnswer);
      }
    } else {
      lastSpokenTurnIdRef.current = null;
      setPreferTextFallback(false);
    }
    setActiveMode(nextMode);
    updateSession(session.id, (prev) => ({
      ...prev,
      selectedMode: nextMode,
    }));
  }

  function handleRepeatQuestion() {
    const provider = voiceProviderRef.current;
    if (!provider || !latestInterviewerEntry) return;
    if (isMuted) {
      setIsMuted(false);
      isMutedRef.current = false;
    }
    provider.stopListening();
    void provider.speak(latestInterviewerEntry.text, {
      rate: speechRate,
      voiceId: selectedVoiceId || undefined,
    });
  }

  function handleToggleMute() {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    isMutedRef.current = nextMuted;
    if (nextMuted) {
      voiceProviderRef.current?.stopSpeaking();
    }
  }

  function handleToggleMic() {
    const provider = voiceProviderRef.current;
    if (!provider || isInterviewerThinking || isComplete) return;

    if (voiceState === "listening") {
      provider.stopListening();
    } else {
      setVoiceError(null);
      setPreferTextFallback(false);
      void provider.startListening();
    }
  }

  function handleClearVoiceDraft() {
    voiceProviderRef.current?.resetTranscript();
    setVoiceFinalText("");
    setVoiceInterimText("");
    setVoiceError(null);
  }

  function handleSwitchToTextFallback() {
    voiceProviderRef.current?.stopListening();
    if (combinedVoiceAnswer && !answerDraft.trim()) {
      setAnswerDraft(combinedVoiceAnswer);
    }
    setPreferTextFallback(true);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  }

  function handleDoneAnsweringVoice() {
    const provider = voiceProviderRef.current;
    provider?.stopListening();
    const text = combinedVoiceAnswer.trim();
    if (!text) {
      setVoiceError({
        code: "no_speech",
        message:
          "No spoken words were captured yet. Click Start Speaking to record your answer, or type your answer below.",
      });
      return;
    }
    provider?.resetTranscript();
    setVoiceFinalText("");
    setVoiceInterimText("");
    setVoiceError(null);
    void submitAnswer(text, "voice");
  }

  async function submitAnswer(
    textToSubmit: string,
    inputMethod: "text" | "voice" = "text"
  ) {
    const trimmed = textToSubmit.trim();
    if (!trimmed || isInterviewerThinking || isComplete) return;

    voiceProviderRef.current?.stopSpeaking();
    voiceProviderRef.current?.stopListening();

    setApiError(null);
    const candidateTurn: TranscriptEntry = {
      id: `turn-c-${Date.now()}`,
      role: "candidate",
      text: trimmed,
      timestamp: new Date().toISOString(),
      questionIndex,
      durationSeconds: questionElapsedSec,
      inputMethod,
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
      if (activeMode === "text" || showTextFallbackInVoice) {
        textareaRef.current?.focus();
      }
    }
  }

  async function handleFinishAndScore() {
    voiceProviderRef.current?.stopSpeaking();
    voiceProviderRef.current?.stopListening();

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
    void submitAnswer(answerDraft, "text");
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submitAnswer(answerDraft, "text");
    }
  }

  const englishVoices = voices.filter((v) =>
    v.lang.toLowerCase().startsWith("en")
  );
  const voiceOptionsToDisplay =
    englishVoices.length > 0 ? englishVoices : voices;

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

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          {/* Text / Voice Mode Toggle */}
          <div
            role="group"
            aria-label="Practice mode"
            className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-xs"
          >
            <button
              id="mode-switch-text"
              type="button"
              onClick={() => handleModeSwitch("text")}
              aria-pressed={activeMode === "text"}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                activeMode === "text"
                  ? "bg-white text-[var(--ink-primary)] shadow-2xs"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
              Text
            </button>
            <button
              id="mode-switch-voice"
              type="button"
              onClick={() => handleModeSwitch("voice")}
              aria-pressed={activeMode === "voice"}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                activeMode === "voice"
                  ? "bg-white text-[var(--accent-primary)] shadow-2xs"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              Voice
            </button>
          </div>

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

      {/* Voice Stage: Live Captions + Audio Controls */}
      {activeMode === "voice" && (
        <section
          id="voice-stage-card"
          aria-label="Voice interviewer and live captions"
          className="ib-card p-5 space-y-4 border-[var(--accent-border)] bg-gradient-to-b from-[var(--accent-soft)]/35 to-white"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                id="voice-status-badge"
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${
                  voiceState === "speaking"
                    ? "bg-[var(--accent-soft)] text-[var(--accent-primary)] border-[var(--accent-border)]"
                    : voiceState === "listening"
                      ? "bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]"
                      : isInterviewerThinking
                        ? "bg-[var(--amber-bg)] text-[var(--amber-ink)] border-[var(--amber-border)]"
                        : "bg-white text-[var(--ink-secondary)] border-[var(--border-hairline)]"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    voiceState === "speaking"
                      ? "bg-[var(--accent-primary)] animate-pulse"
                      : voiceState === "listening"
                        ? "bg-[#dc2626] animate-pulse"
                        : isInterviewerThinking
                          ? "bg-[var(--amber-ink)] animate-pulse"
                          : "bg-[var(--ink-muted)]"
                  }`}
                  aria-hidden="true"
                />
                {voiceState === "speaking"
                  ? "Interviewer speaking"
                  : voiceState === "listening"
                    ? "Listening to your mic"
                    : isInterviewerThinking
                      ? "Interviewer thinking"
                      : isMuted
                        ? "Audio muted (captions on)"
                        : "Ready"}
              </span>

              <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                Live Captions
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                id="voice-repeat-button"
                type="button"
                onClick={handleRepeatQuestion}
                disabled={isInterviewerThinking || !latestInterviewerEntry}
                className="ib-btn-secondary !py-1.5 !px-3 text-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Repeat Question
              </button>

              <button
                id="voice-mute-toggle"
                type="button"
                onClick={handleToggleMute}
                aria-pressed={isMuted}
                className="ib-btn-secondary !py-1.5 !px-3 text-xs"
              >
                {isMuted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                    Unmute
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Mute
                  </>
                )}
              </button>

              <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                <span className="sr-only">Speech speed</span>
                <select
                  id="voice-rate-select"
                  value={speechRate}
                  onChange={(e) => setSpeechRate(Number(e.target.value))}
                  aria-label="Interviewer speech speed"
                  className="rounded-lg border border-[var(--border-hairline)] bg-white px-2 py-1.5 text-xs font-mono text-[var(--ink-primary)]"
                >
                  {SPEECH_RATE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {voiceOptionsToDisplay.length > 0 && (
                <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                  <span className="sr-only">Interviewer voice</span>
                  <select
                    id="voice-voice-select"
                    value={selectedVoiceId}
                    onChange={(e) => setSelectedVoiceId(e.target.value)}
                    aria-label="Interviewer voice"
                    className="max-w-[160px] rounded-lg border border-[var(--border-hairline)] bg-white px-2 py-1.5 text-xs text-[var(--ink-primary)] truncate"
                  >
                    <option value="">Default voice</option>
                    {voiceOptionsToDisplay.slice(0, 12).map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>

          {/* Synchronized Live Captions */}
          <div
            id="voice-live-captions"
            role="status"
            aria-live="polite"
            className="rounded-xl bg-white border border-[var(--border-hairline)] p-4 text-sm sm:text-[0.95rem] leading-relaxed text-[var(--ink-primary)] whitespace-pre-line"
          >
            {captionState.text || latestInterviewerEntry?.text || ""}
          </div>
        </section>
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
        className={`ib-card p-5 sm:p-6 space-y-5 overflow-y-auto ${
          activeMode === "voice"
            ? "min-h-[220px] max-h-[340px]"
            : "min-h-[360px] max-h-[540px]"
        }`}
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
                {!isInterviewer && entry.inputMethod === "voice" && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-primary)] font-medium">
                    <Mic className="w-2.5 h-2.5" aria-hidden="true" />
                    Voice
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
                Ready to review your 1 to 4 rubric scores, verbatim transcript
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
        <div className="space-y-4">
          {/* Voice Mode Microphone Controls & Fallback Banner */}
          {activeMode === "voice" && (
            <section
              id="voice-answer-card"
              aria-label="Voice answer controls"
              className="ib-card p-5 space-y-4"
            >
              {/* Fallback notice when mic is denied, STT unsupported, or user chose text */}
              {showTextFallbackInVoice && (
                <div
                  id="voice-fallback-banner"
                  role="alert"
                  className="rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] p-4 text-sm text-[var(--amber-ink)] space-y-2"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="w-4 h-4 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <div className="space-y-1 flex-1 min-w-0">
                      <p className="font-semibold">
                        {!voiceCapabilities.sttSupported ||
                        voiceError?.code === "stt_unsupported"
                          ? "Speech recognition is not supported in this browser"
                          : voiceError?.code === "mic_denied"
                            ? "Microphone access was denied"
                            : voiceError?.code === "audio_capture"
                              ? "No microphone detected"
                              : "Typing your answer (text fallback active)"}
                      </p>
                      <p className="text-xs sm:text-sm leading-relaxed">
                        {voiceError?.message ||
                          (!voiceCapabilities.sttSupported
                            ? `Built-in browser speech recognition is unavailable here. ${SUPPORTED_STT_BROWSERS_NOTE}`
                            : "You can type your answer below while continuing to hear the interviewer aloud.")}
                      </p>
                      {(!voiceCapabilities.sttSupported ||
                        voiceError?.code === "stt_unsupported") && (
                        <p className="text-xs font-medium">
                          Supported browsers for microphone recognition: Chrome,
                          Edge, and Safari (Firefox is not currently supported).
                        </p>
                      )}
                    </div>
                  </div>

                  {voiceCapabilities.sttSupported && (
                    <div className="pt-1">
                      <button
                        id="voice-retry-mic-button"
                        type="button"
                        onClick={handleToggleMic}
                        className="ib-btn-secondary !py-1.5 !px-3 text-xs"
                      >
                        <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                        Try Microphone Again
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Active Voice Recording Interface (when STT is supported and fallback is not active) */}
              {!showTextFallbackInVoice && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Your spoken answer
                    </p>
                  </div>

                  {/* Live Interim + Final Transcript Preview */}
                  <div
                    id="voice-live-transcript"
                    aria-live="polite"
                    className={`min-h-[88px] rounded-xl border p-3.5 text-sm leading-relaxed ${
                      voiceState === "listening"
                        ? "border-[#fca5a5] bg-[#fef2f2]/40"
                        : "border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60"
                    }`}
                  >
                    {combinedVoiceAnswer ? (
                      <p className="text-[var(--ink-primary)]">
                        <span>{voiceFinalText}</span>
                        {voiceFinalText && voiceInterimText ? " " : ""}
                        {voiceInterimText && (
                          <span className="italic text-[var(--ink-muted)]">
                            {voiceInterimText}
                          </span>
                        )}
                      </p>
                    ) : (
                      <p className="text-[var(--ink-muted)]">
                        {voiceState === "listening"
                          ? "Listening... speak naturally as you would in a real interview. Click \"I'm done answering\" when you finish."
                          : "Click \"Start Speaking\" to answer by microphone. Your words will appear live here before you submit."}
                      </p>
                    )}
                  </div>

                  {voiceError &&
                    voiceError.code !== "mic_denied" &&
                    voiceError.code !== "stt_unsupported" && (
                      <p
                        id="voice-inline-hint"
                        role="status"
                        className="text-xs text-[var(--amber-ink)] bg-[var(--amber-bg)] border border-[var(--amber-border)] rounded-lg px-3 py-2"
                      >
                        {voiceError.message}
                      </p>
                    )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        id="voice-mic-toggle"
                        type="button"
                        onClick={handleToggleMic}
                        disabled={isInterviewerThinking || isScoring}
                        className={`inline-flex items-center gap-2 text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors cursor-pointer disabled:opacity-50 ${
                          voiceState === "listening"
                            ? "bg-[#dc2626] text-white hover:bg-[#b91c1c]"
                            : "bg-white text-[var(--ink-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        {voiceState === "listening" ? (
                          <>
                            <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                            Pause Mic
                          </>
                        ) : (
                          <>
                            <Mic className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
                            {combinedVoiceAnswer
                              ? "Resume Speaking"
                              : "Start Speaking"}
                          </>
                        )}
                      </button>

                      <button
                        id="voice-switch-to-text-button"
                        type="button"
                        onClick={handleSwitchToTextFallback}
                        disabled={isInterviewerThinking || isScoring}
                        className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2.5 rounded-xl bg-white text-[var(--ink-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Keyboard className="w-4 h-4 text-[var(--ink-secondary)]" aria-hidden="true" />
                        Type answer instead
                      </button>

                      {combinedVoiceAnswer && (
                        <button
                          id="voice-clear-transcript"
                          type="button"
                          onClick={handleClearVoiceDraft}
                          disabled={isInterviewerThinking || isScoring}
                          className="ib-btn-secondary !py-2.5 !px-3 text-xs"
                        >
                          <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                          Clear
                        </button>
                      )}
                    </div>

                    <button
                      id="voice-done-answering-button"
                      type="button"
                      onClick={handleDoneAnsweringVoice}
                      disabled={
                        !combinedVoiceAnswer ||
                        isInterviewerThinking ||
                        isScoring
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
                          I&apos;m done answering
                          <Send className="w-4 h-4" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>

                  <p className="text-xs text-[var(--ink-muted)]">
                    {followUpCount === 0
                      ? "Your answer will not be sent automatically during brief pauses. Click \"I'm done answering\" when you are ready for 1 to 2 follow-ups."
                      : `Follow-up ${followUpCount} of up to 2 on Question ${questionIndex + 1}. Click "I'm done answering" when finished.`}
                  </p>
                </div>
              )}

              {/* Short Privacy Note for Browser Speech Recognition */}
              <div
                id="voice-privacy-note"
                className="border-t border-[var(--border-hairline)] pt-3 flex items-start gap-2 text-xs text-[var(--ink-muted)]"
              >
                <Shield
                  className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--ink-secondary)]"
                  aria-hidden="true"
                />
                <p>
                  <strong className="font-medium text-[var(--ink-secondary)]">
                    Privacy note:
                  </strong>{" "}
                  Browser speech recognition may send microphone audio to your
                  browser vendor (such as Google in Chrome, Apple in Safari, or
                  Microsoft in Edge) to transcribe your words. Switch to typed
                  answers anytime.
                </p>
              </div>
            </section>
          )}

          {/* Text Answer Form (primary in Text Mode, automatic fallback in Voice Mode) */}
          {(activeMode === "text" || showTextFallbackInVoice) && (
            <form
              id="interview-answer-form"
              onSubmit={handleFormSubmit}
              className="ib-card p-4 sm:p-5 space-y-3"
            >
              <label
                htmlFor="interview-answer-input"
                className="block text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
              >
                {activeMode === "voice"
                  ? "Type your answer (text fallback)"
                  : "Your answer"}
              </label>
              <textarea
                ref={textareaRef}
                id="interview-answer-input"
                rows={4}
                placeholder="Type your response as you would speak it in a real interview... (Enter to send, Shift+Enter for a new line)"
                value={answerDraft}
                onChange={(e) => setAnswerDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isInterviewerThinking || isScoring}
                className="ib-input resize-y"
              />
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-0.5">
                  <span className="block text-xs text-[var(--ink-muted)]">
                    {followUpCount === 0
                      ? "The interviewer will listen and ask 1 to 2 follow-ups based on your specifics."
                      : `Follow-up ${followUpCount} of up to 2 on Question ${questionIndex + 1}.`}
                  </span>
                  <span
                    id="interview-keyboard-hint"
                    className="block text-[11px] text-[var(--ink-muted)]"
                  >
                    Press <kbd className="font-mono px-1 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">Enter</kbd> to send, <kbd className="font-mono px-1 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">Shift+Enter</kbd> for a new line.
                  </span>
                </div>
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
      )}
    </div>
  );
}
