"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Code2,
  Flag,
  Keyboard,
  Lightbulb,
  Loader2,
  Lock,
  MessageSquareText,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Square,
  Terminal,
  UserCheck,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import { ErrorBanner } from "@/components/ErrorBanner";
import {
  EstimatedProgressCard,
  type ProgressStep,
} from "@/components/EstimatedProgressCard";
import {
  PyodideWorkerRunner,
  type PyodideProgressState,
} from "@/lib/pyodide/runner";
import {
  getServerSessionsSnapshot,
  listSessions,
  subscribeSessions,
  updateSession,
} from "@/lib/storage/sessions";
import {
  LEVEL_LABELS,
  ROUND_LABELS,
  type ApiErrorPayload,
  type CodingHintRecord,
  type CodingProblem,
  type CodingTestCase,
  type CodingTestResult,
  type InterviewFeedback,
  type InterviewSessionRecord,
  type TranscriptEntry,
} from "@/lib/types/interview";
import {
  createVoiceProvider,
  SUPPORTED_STT_BROWSERS_NOTE,
  type VoiceCapabilities,
  type VoiceErrorCode,
  type VoiceLifecycleState,
  type VoiceProvider,
} from "@/lib/voice";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), {
  ssr: false,
  loading: () => (
    <div className="h-[340px] w-full flex items-center justify-center bg-[#f8f9fa] text-xs text-[var(--ink-muted)] font-mono">
      <Loader2 className="w-4 h-4 animate-spin mr-2" aria-hidden="true" />
      Loading Monaco Python editor...
    </div>
  ),
});

const emptySubscribe = () => () => {};

const HINT_TIER_META: Array<{
  level: 1 | 2 | 3;
  label: string;
  subtitle: string;
}> = [
  { level: 1, label: "Hint 1: Nudge", subtitle: "Gentle direction" },
  { level: 2, label: "Hint 2: Approach", subtitle: "Strategy & data structure" },
  { level: 3, label: "Hint 3: Near-Solution", subtitle: "Step-by-step blueprint" },
];

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

interface CodingInterviewViewProps {
  sessionId: string;
}

export function CodingInterviewView({ sessionId }: CodingInterviewViewProps) {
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
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[var(--ink-muted)]">
        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" aria-hidden="true" />
        Preparing Live Coding Mode...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16">
        <div className="ib-card p-8 text-center space-y-4">
          <h1 className="text-2xl font-bold text-[var(--ink-primary)]">
            Interview session not found
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            This session is not stored in this browser&apos;s local storage.
            Start a fresh intake to begin.
          </p>
          <Link href="/" className="ib-btn-primary inline-flex">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Back to intake
          </Link>
        </div>
      </div>
    );
  }

  // Strictly enforce technical-rounds-only rule in the UI as well as the API
  if (session.intake.round !== "technical") {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16">
        <div className="ib-card p-8 text-center space-y-4">
          <h1 className="text-2xl font-bold text-[var(--ink-primary)]">
            Live Coding Mode is for Technical rounds only
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            This session is configured for a{" "}
            <strong>{ROUND_LABELS[session.intake.round]}</strong> round. Return
            to your brief to practice in Text or Voice Mode, or start a new
            Technical round setup.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              href={`/session/${session.id}/brief`}
              className="ib-btn-primary inline-flex"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              Back to Brief
            </Link>
            <Link href="/" className="ib-btn-secondary inline-flex">
              Start Technical Round
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ActiveCodingWorkspace
      key={session.id}
      session={session}
      router={router}
    />
  );
}

function createInitialCodingTranscript(
  problem: CodingProblem | null,
  existing?: TranscriptEntry[]
): TranscriptEntry[] {
  if (existing && existing.length > 0) return existing;
  if (!problem) return [];
  return [
    {
      id: `coding-open-${problem.id}`,
      role: "interviewer",
      text: `Let's work through "${problem.title}" together. Before you dive into coding, feel free to talk through your initial approach, edge cases, and expected complexity. Click Run Examples anytime to test your code, and Submit & Score when you are ready.`,
      timestamp: new Date().toISOString(),
      questionIndex: 0,
      isFollowUp: false,
    },
  ];
}

function ActiveCodingWorkspace({
  session,
  router,
}: {
  session: InterviewSessionRecord;
  router: ReturnType<typeof useRouter>;
}) {
  const initialProblem = session.codingState?.problem ?? null;

  const [problem, setProblem] = useState<CodingProblem | null>(initialProblem);
  const [code, setCode] = useState<string>(
    session.codingState?.code ?? initialProblem?.starterCode ?? ""
  );
  const [hintsRevealed, setHintsRevealed] = useState<CodingHintRecord[]>(
    session.codingState?.hintsRevealed ?? []
  );
  const [visibleResults, setVisibleResults] = useState<CodingTestResult[]>(
    session.codingState?.lastVisibleResults ?? []
  );
  const [hiddenResults, setHiddenResults] = useState<CodingTestResult[]>(
    session.codingState?.lastHiddenResults ?? []
  );
  const [stdout, setStdout] = useState<string>(
    session.codingState?.lastStdout ?? ""
  );
  const [runError, setRunError] = useState<string | null>(
    session.codingState?.lastError ?? null
  );
  const [transcript, setTranscript] = useState<TranscriptEntry[]>(() =>
    createInitialCodingTranscript(initialProblem, session.transcript)
  );

  const [isGeneratingProblem, setIsGeneratingProblem] = useState(false);
  const [isLoadingHintLevel, setIsLoadingHintLevel] = useState<number | null>(
    null
  );
  const [isRunningCode, setIsRunningCode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<string>("");
  const [apiError, setApiError] = useState<ApiErrorPayload | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [usePlainEditor, setUsePlainEditor] = useState(false);

  // Pyodide Web Worker runtime state
  const [pyodideState, setPyodideState] = useState<PyodideProgressState>({
    status: "idle",
    percent: 0,
    stage: "Starting Python runtime...",
  });
  const pyodideRunnerRef = useRef<PyodideWorkerRunner | null>(null);

  // Interviewer Side Panel state (supports both Text and Voice via Phase 3 VoiceProvider)
  const [chatMode, setChatMode] = useState<"text" | "voice">("text");
  const [chatDraft, setChatDraft] = useState("");
  const [isChatThinking, setIsChatThinking] = useState(false);
  const [voiceCapabilities, setVoiceCapabilities] =
    useState<VoiceCapabilities>({
      ttsSupported: true,
      sttSupported: true,
      micPermission: "unknown",
      supportedBrowsersNote: SUPPORTED_STT_BROWSERS_NOTE,
    });
  const [voiceState, setVoiceState] = useState<VoiceLifecycleState>("idle");
  const [isMuted, setIsMuted] = useState(false);
  const [voiceFinalText, setVoiceFinalText] = useState("");
  const [voiceInterimText, setVoiceInterimText] = useState("");
  const [voiceError, setVoiceError] = useState<{
    code: VoiceErrorCode;
    message: string;
  } | null>(null);
  const [preferChatTextFallback, setPreferChatTextFallback] = useState(false);

  const voiceProviderRef = useRef<VoiceProvider | null>(null);
  const isMutedRef = useRef(isMuted);
  const lastSpokenIdRef = useRef<string | null>(null);
  const autoGenStartedRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  // Mount & pre-warm the Pyodide Web Worker
  useEffect(() => {
    const runner = new PyodideWorkerRunner();
    pyodideRunnerRef.current = runner;
    const unsubscribe = runner.onProgress((nextState) => {
      setPyodideState(nextState);
    });
    void runner.init().catch(() => {
      // Error state is already surfaced via onProgress
    });
    return () => {
      unsubscribe();
      runner.dispose();
      pyodideRunnerRef.current = null;
    };
  }, []);

  // Mount / dispose VoiceProvider when side panel switches to Voice mode
  useEffect(() => {
    if (chatMode !== "voice") {
      voiceProviderRef.current?.dispose();
      voiceProviderRef.current = null;
      return;
    }

    const provider = createVoiceProvider();
    voiceProviderRef.current = provider;

    const unsubscribe = provider.onEvent((event) => {
      if (event.type === "state") {
        setVoiceState(event.state);
      } else if (event.type === "transcript") {
        setVoiceFinalText(event.finalText);
        setVoiceInterimText(event.interimText);
        if (event.combinedText.trim()) {
          setVoiceError((prev) => (prev?.code === "no_speech" ? null : prev));
        }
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
      if (!cancelled) {
        setVoiceCapabilities(caps);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      provider.dispose();
      voiceProviderRef.current = null;
    };
  }, [chatMode]);

  // Session coding timer
  useEffect(() => {
    if (isSubmitting) return;
    const interval = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isSubmitting]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript.length, isChatThinking]);

  const latestInterviewerMsg = [...transcript]
    .reverse()
    .find((t) => t.role === "interviewer");

  // Auto-speak interviewer replies when side panel is in Voice mode
  useEffect(() => {
    if (chatMode !== "voice" || !latestInterviewerMsg) return;
    if (lastSpokenIdRef.current === latestInterviewerMsg.id) return;
    lastSpokenIdRef.current = latestInterviewerMsg.id;

    const text = latestInterviewerMsg.text;
    const timer = window.setTimeout(() => {
      const provider = voiceProviderRef.current;
      if (provider && !isMutedRef.current) {
        void provider.speak(text);
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [chatMode, latestInterviewerMsg]);

  function persistCodingState(partial: {
    problem?: CodingProblem;
    code?: string;
    hintsRevealed?: CodingHintRecord[];
    lastVisibleResults?: CodingTestResult[];
    lastHiddenResults?: CodingTestResult[];
    lastStdout?: string;
    lastError?: string | null;
    nextTranscript?: TranscriptEntry[];
  }) {
    const activeProb = partial.problem ?? problem;
    if (!activeProb) return;
    updateSession(session.id, (prev) => ({
      ...prev,
      selectedMode: "coding",
      ...(partial.nextTranscript ? { transcript: partial.nextTranscript } : {}),
      codingState: {
        problem: activeProb,
        code: partial.code ?? code,
        hintsRevealed: partial.hintsRevealed ?? hintsRevealed,
        lastVisibleResults: partial.lastVisibleResults ?? visibleResults,
        lastHiddenResults: partial.lastHiddenResults ?? hiddenResults,
        lastStdout: partial.lastStdout ?? stdout,
        lastError:
          partial.lastError === null
            ? undefined
            : (partial.lastError ?? runError ?? undefined),
      },
    }));
  }

  async function handleGenerateProblem() {
    setApiError(null);
    setIsGeneratingProblem(true);
    try {
      const response = await fetch("/api/coding/problem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intake: session.intake,
          brief: session.brief,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const payload: ApiErrorPayload =
          data && typeof data === "object" && "code" in data && "message" in data
            ? (data as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not generate a verified coding problem.",
              };
        setApiError(payload);
        return;
      }

      const generated = (data as { problem?: CodingProblem })?.problem;
      if (!generated) {
        setApiError({
          code: "PARSE_ERROR",
          message: "Received an empty coding problem from the server.",
        });
        return;
      }

      const openingTranscript = createInitialCodingTranscript(generated);
      setProblem(generated);
      setCode(generated.starterCode);
      setHintsRevealed([]);
      setVisibleResults([]);
      setHiddenResults([]);
      setStdout("");
      setRunError(null);
      setTranscript(openingTranscript);
      setElapsedSec(0);
      lastSpokenIdRef.current = null;

      updateSession(session.id, (prev) => ({
        ...prev,
        selectedMode: "coding",
        transcript: openingTranscript,
        feedback: undefined,
        codingState: {
          problem: generated,
          code: generated.starterCode,
          hintsRevealed: [],
        },
      }));
    } catch {
      setApiError({
        code: "UPSTREAM_ERROR",
        message: "Network error while generating your coding problem.",
      });
    } finally {
      setIsGeneratingProblem(false);
    }
  }

  // Auto-generate problem once if session has no problem yet
  useEffect(() => {
    if (problem || autoGenStartedRef.current) return;
    autoGenStartedRef.current = true;
    const timer = window.setTimeout(() => {
      void handleGenerateProblem();
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleCodeChange(nextCode: string) {
    setCode(nextCode);
    if (problem) {
      persistCodingState({ code: nextCode });
    }
  }

  async function handleRunExamples() {
    if (!problem || !pyodideRunnerRef.current || isRunningCode || isSubmitting) {
      return;
    }
    setApiError(null);
    setRunError(null);
    setIsRunningCode(true);

    try {
      const output = await pyodideRunnerRef.current.runTests({
        code,
        functionName: problem.functionName,
        tests: problem.visibleTests,
        hidden: false,
        timeoutMs: 5000,
      });

      setStdout(output.stdout);
      setRunError(output.error);
      setVisibleResults(output.results);

      persistCodingState({
        code,
        lastVisibleResults: output.results,
        lastStdout: output.stdout,
        lastError: output.error,
      });
    } finally {
      setIsRunningCode(false);
    }
  }

  async function handleRevealHint(level: 1 | 2 | 3) {
    if (!problem || isLoadingHintLevel !== null) return;
    if (hintsRevealed.some((h) => h.level === level)) return;

    setApiError(null);
    setIsLoadingHintLevel(level);
    try {
      const response = await fetch("/api/coding/hint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemId: problem.id,
          problemToken: problem.problemToken,
          level,
          problemTitle: problem.title,
          problemStatement: problem.statement,
          constraints: problem.constraints,
          code,
          starterCode: problem.starterCode,
          lastVisibleResults:
            visibleResults.length > 0 ? visibleResults : undefined,
          lastError: runError || undefined,
          lastStdout: stdout || undefined,
          previousHints: hintsRevealed.map((h) => ({
            level: h.level,
            text: h.text,
          })),
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const payload: ApiErrorPayload =
          data && typeof data === "object" && "code" in data && "message" in data
            ? (data as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not reveal hint. Please try again.",
              };
        setApiError(payload);
        return;
      }

      const hint = (data as { hint?: CodingHintRecord })?.hint;
      if (!hint) return;

      const updatedHints = [...hintsRevealed, hint].sort(
        (a, b) => a.level - b.level
      );
      setHintsRevealed(updatedHints);
      persistCodingState({ hintsRevealed: updatedHints });
    } catch {
      setApiError({
        code: "UPSTREAM_ERROR",
        message: "Network error while requesting hint.",
      });
    } finally {
      setIsLoadingHintLevel(null);
    }
  }

  async function handleSubmitAndScore() {
    if (!problem || !pyodideRunnerRef.current || isSubmitting || isRunningCode) {
      return;
    }

    voiceProviderRef.current?.stopSpeaking();
    voiceProviderRef.current?.stopListening();
    setApiError(null);
    setIsSubmitting(true);
    setSubmitStatus("Unlocking hidden tests...");

    try {
      // Step 1: Unseal hidden tests strictly at Submit & Score time (referenceSolution never sent)
      const hiddenRes = await fetch("/api/coding/hidden-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemId: problem.id,
          problemToken: problem.problemToken,
        }),
      });
      const hiddenData = await hiddenRes.json().catch(() => null);
      if (!hiddenRes.ok) {
        const payload: ApiErrorPayload =
          hiddenData &&
          typeof hiddenData === "object" &&
          "code" in hiddenData &&
          "message" in hiddenData
            ? (hiddenData as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not load hidden test suite for submission.",
              };
        setApiError(payload);
        setIsSubmitting(false);
        setSubmitStatus("");
        return;
      }

      const hiddenTests = (hiddenData as { hiddenTests?: CodingTestCase[] })
        ?.hiddenTests;
      const expectedComplexity =
        (hiddenData as { expectedComplexity?: string })?.expectedComplexity ??
        problem.expectedComplexity;

      if (!hiddenTests || hiddenTests.length === 0) {
        setApiError({
          code: "PARSE_ERROR",
          message: "Hidden test suite was empty. Please regenerate the problem.",
        });
        setIsSubmitting(false);
        setSubmitStatus("");
        return;
      }

      // Step 2: Execute hidden tests in the Pyodide Web Worker (with 5-second timeout protection)
      setSubmitStatus(
        `Running ${hiddenTests.length} hidden tests in Python Web Worker...`
      );
      const hiddenOutput = await pyodideRunnerRef.current.runTests({
        code,
        functionName: problem.functionName,
        tests: hiddenTests,
        hidden: true,
        timeoutMs: 5000,
      });

      setHiddenResults(hiddenOutput.results);
      if (hiddenOutput.stdout) {
        setStdout(hiddenOutput.stdout);
      }
      if (hiddenOutput.error) {
        setRunError(hiddenOutput.error);
      }

      const hiddenPassedCount = hiddenOutput.results.filter(
        (r) => r.passed
      ).length;
      setSubmitStatus(
        `Hidden tests: ${hiddenPassedCount}/${hiddenOutput.results.length} passed. Scoring your solution...`
      );

      // Step 3: Score using Technical Rubric (code, explanation transcript, hidden tests, hints)
      const scoreRes = await fetch("/api/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intake: session.intake,
          brief: session.brief,
          rubricType: "technical",
          transcript,
          code,
          starterCode: problem.starterCode,
          problemTitle: problem.title,
          problemStatement: problem.statement,
          expectedComplexity,
          hintsRevealed,
          visibleResults,
          hiddenResults: hiddenOutput.results,
        }),
      });

      const scoreData = await scoreRes.json().catch(() => null);
      if (!scoreRes.ok) {
        const payload: ApiErrorPayload =
          scoreData &&
          typeof scoreData === "object" &&
          "code" in scoreData &&
          "message" in scoreData
            ? (scoreData as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not score your coding submission. Please try again.",
              };
        setApiError(payload);
        setIsSubmitting(false);
        setSubmitStatus("");
        return;
      }

      const feedback = (scoreData as { feedback?: InterviewFeedback })?.feedback;
      if (!feedback) {
        setApiError({
          code: "PARSE_ERROR",
          message: "Received an empty feedback report from the server.",
        });
        setIsSubmitting(false);
        setSubmitStatus("");
        return;
      }

      updateSession(session.id, (prev) => ({
        ...prev,
        selectedMode: "coding",
        transcript,
        feedback,
        completedAt: new Date().toISOString(),
        codingState: {
          problem,
          code,
          hintsRevealed,
          lastVisibleResults: visibleResults,
          lastHiddenResults: hiddenOutput.results,
          lastStdout: hiddenOutput.stdout || stdout,
          lastError: hiddenOutput.error ?? undefined,
        },
      }));

      router.push(`/session/${session.id}/feedback`);
    } catch {
      setApiError({
        code: "UPSTREAM_ERROR",
        message: "Network error while submitting your solution for scoring.",
      });
      setIsSubmitting(false);
      setSubmitStatus("");
    }
  }

  async function sendChatMessage(
    messageText: string,
    inputMethod: "text" | "voice"
  ) {
    const trimmed = messageText.trim();
    if (!trimmed || !problem || isChatThinking || isSubmitting) return;

    voiceProviderRef.current?.stopSpeaking();
    voiceProviderRef.current?.stopListening();
    setApiError(null);

    const userTurn: TranscriptEntry = {
      id: `coding-c-${Date.now()}`,
      role: "candidate",
      text: trimmed,
      timestamp: new Date().toISOString(),
      questionIndex: 0,
      durationSeconds: elapsedSec,
      inputMethod,
    };

    const nextTranscript = [...transcript, userTurn];
    setTranscript(nextTranscript);
    setChatDraft("");
    persistCodingState({ nextTranscript });

    setIsChatThinking(true);
    try {
      const response = await fetch("/api/coding/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intake: session.intake,
          problemId: problem.id,
          problemToken: problem.problemToken,
          problemTitle: problem.title,
          problemStatement: problem.statement,
          constraints: problem.constraints,
          functionName: problem.functionName,
          code,
          lastStdout: stdout || undefined,
          lastError: runError || undefined,
          lastVisibleResults:
            visibleResults.length > 0 ? visibleResults : undefined,
          hintsRevealed,
          transcript: nextTranscript,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const payload: ApiErrorPayload =
          data && typeof data === "object" && "code" in data && "message" in data
            ? (data as ApiErrorPayload)
            : {
                code: "UPSTREAM_ERROR",
                message: "Could not get the interviewer's response.",
              };
        setApiError(payload);
        return;
      }

      const reply = (data as { message?: string })?.message;
      if (!reply) return;

      const interviewerTurn: TranscriptEntry = {
        id: `coding-i-${Date.now()}`,
        role: "interviewer",
        text: reply,
        timestamp: new Date().toISOString(),
        questionIndex: 0,
        isFollowUp: true,
      };
      const updatedTranscript = [...nextTranscript, interviewerTurn];
      setTranscript(updatedTranscript);
      persistCodingState({ nextTranscript: updatedTranscript });
    } catch {
      setApiError({
        code: "UPSTREAM_ERROR",
        message: "Network error while contacting the technical interviewer.",
      });
    } finally {
      setIsChatThinking(false);
    }
  }

  const combinedVoiceAnswer = [voiceFinalText.trim(), voiceInterimText.trim()]
    .filter(Boolean)
    .join(" ");

  const sttUnavailableOrDenied =
    !voiceCapabilities.sttSupported ||
    voiceError?.code === "mic_denied" ||
    voiceError?.code === "stt_unsupported" ||
    voiceError?.code === "audio_capture";

  const showVoiceTextFallback =
    chatMode === "voice" && (sttUnavailableOrDenied || preferChatTextFallback);

  function handleVoiceMicToggle() {
    const provider = voiceProviderRef.current;
    if (!provider || isChatThinking || isSubmitting) return;
    if (voiceState === "listening") {
      provider.stopListening();
    } else {
      setVoiceError(null);
      setPreferChatTextFallback(false);
      void provider.startListening();
    }
  }

  function handleVoiceDoneAnswering() {
    const provider = voiceProviderRef.current;
    provider?.stopListening();
    const text = combinedVoiceAnswer.trim();
    if (!text) {
      setVoiceError({
        code: "no_speech",
        message:
          "No spoken words captured yet. Click Start Speaking or type your explanation below.",
      });
      return;
    }
    provider?.resetTranscript();
    setVoiceFinalText("");
    setVoiceInterimText("");
    setVoiceError(null);
    void sendChatMessage(text, "voice");
  }

  function handleRepeatInterviewer() {
    if (!latestInterviewerMsg || !voiceProviderRef.current) return;
    if (isMuted) {
      setIsMuted(false);
      isMutedRef.current = false;
    }
    voiceProviderRef.current.stopListening();
    void voiceProviderRef.current.speak(latestInterviewerMsg.text);
  }

  const visiblePassedCount = visibleResults.filter((r) => r.passed).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-12 space-y-5">
      {/* Top Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href={`/session/${session.id}/brief`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Research Brief
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--ink-primary)]">
              {session.intake.company}: Live Coding Mode
            </h1>
            <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-secondary)]">
              {LEVEL_LABELS[session.intake.level]}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Pyodide Runtime Status Pill */}
          <div
            id="pyodide-status-pill"
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-2 text-xs font-medium px-3 py-1.5 rounded-lg border ${
              pyodideState.status === "ready"
                ? "bg-[#edf7f0] border-[#bbf7d0] text-[#166534]"
                : pyodideState.status === "error"
                  ? "bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-ink)]"
                  : "bg-white border-[var(--border-hairline)] text-[var(--ink-secondary)]"
            }`}
          >
            {pyodideState.status === "loading" && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" aria-hidden="true" />
            )}
            {pyodideState.status === "ready" && (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {pyodideState.status === "error" && (
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {pyodideState.status === "ready"
                ? "Python Ready"
                : pyodideState.status === "error"
                  ? "Python Load Failed"
                  : `${pyodideState.stage} (${pyodideState.percent}%)`}
            </span>
          </div>

          <div
            id="coding-timer"
            aria-label={`Elapsed coding time ${formatTimer(elapsedSec)}`}
            className="inline-flex items-center gap-1.5 font-mono text-xs font-medium bg-white border border-[var(--border-hairline)] px-3 py-1.5 rounded-lg text-[var(--ink-primary)]"
          >
            <Clock className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            {formatTimer(elapsedSec)}
          </div>

          <button
            id="coding-new-problem-button"
            type="button"
            onClick={() => void handleGenerateProblem()}
            disabled={isGeneratingProblem || isSubmitting || isRunningCode}
            className="ib-btn-secondary !py-1.5 !px-3 text-xs"
          >
            {isGeneratingProblem ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            New Problem
          </button>

          <button
            id="coding-submit-button"
            type="button"
            onClick={() => void handleSubmitAndScore()}
            disabled={
              !problem ||
              isSubmitting ||
              isRunningCode ||
              isGeneratingProblem ||
              pyodideState.status === "error"
            }
            className="ib-btn-primary"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                {submitStatus || "Submitting..."}
              </>
            ) : (
              <>
                <Flag className="w-4 h-4" aria-hidden="true" />
                Submit &amp; Score
              </>
            )}
          </button>
        </div>
      </div>

      {/* Pyodide Loading Progress Bar (clearly visible on slow connections) */}
      {pyodideState.status === "loading" && (
        <div
          id="pyodide-loading-bar"
          role="progressbar"
          aria-valuenow={pyodideState.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Loading Python WebAssembly runtime"
          className="ib-card p-3.5 space-y-2"
        >
          <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
            <span className="font-medium">{pyodideState.stage}</span>
            <span className="font-mono font-semibold">
              {pyodideState.percent}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-200"
              style={{ width: `${Math.max(5, pyodideState.percent)}%` }}
            />
          </div>
        </div>
      )}

      {/* Pyodide Load Error Banner with Retry */}
      {pyodideState.status === "error" && (
        <div
          id="pyodide-error-banner"
          role="alert"
          className="rounded-xl border-2 border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger-ink)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">
                In-browser Python runtime (Pyodide) failed to load
              </p>
              <p className="text-xs sm:text-sm opacity-95">
                {pyodideState.error ||
                  "Check your connection or refresh the page to reload the Python WebAssembly runtime."}
              </p>
            </div>
          </div>
          <button
            id="pyodide-retry-button"
            type="button"
            onClick={() => void pyodideRunnerRef.current?.retryInit().catch(() => {})}
            className="ib-btn-secondary shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry Python
          </button>
        </div>
      )}

      {apiError && (
        <ErrorBanner
          error={apiError}
          onRetry={!problem ? () => void handleGenerateProblem() : undefined}
          retryDisabled={isGeneratingProblem}
        />
      )}

      {/* Problem Generation Loading State */}
      {isGeneratingProblem && !problem && (
        <EstimatedProgressCard
          id="coding-problem-loading"
          title="Generating original Python problem & verifying hidden tests..."
          subtitle={`InterBuddy is writing a fresh ${LEVEL_LABELS[session.intake.level]} problem for ${session.intake.company} and verifying a reference solution and rule checks in Pyodide on the server before showing it to you.`}
          estimateNote="Usually takes a few minutes (about 2 to 2.5 minutes)."
          steps={
            [
              { label: "Writing the problem", afterSeconds: 0 },
              { label: "Drafting examples and hidden tests", afterSeconds: 35 },
              { label: "Verifying tests in Python", afterSeconds: 75 },
              { label: "Checking every rule is tested", afterSeconds: 110 },
            ] satisfies ProgressStep[]
          }
        />
      )}

      {/* Main Split Workspace */}
      {problem && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Column: Problem Statement + Examples + Constraints + Tiered Hints */}
          <div className="xl:col-span-5 space-y-5">
            <section
              id="coding-problem-card"
              aria-labelledby="coding-problem-title"
              className="ib-card p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Code2
                      className="w-4 h-4 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <h2
                      id="coding-problem-title"
                      className="text-lg font-bold text-[var(--ink-primary)]"
                    >
                      {problem.title}
                    </h2>
                  </div>
                  <p className="text-xs font-mono text-[var(--ink-muted)]">
                    Function: {problem.functionName}(...)
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                      problem.difficulty === "easy"
                        ? "bg-[#edf7f0] text-[#166534] border-[#bbf7d0]"
                        : problem.difficulty === "medium"
                          ? "bg-[var(--amber-bg)] text-[var(--amber-ink)] border-[var(--amber-border)]"
                          : "bg-[var(--danger-bg)] text-[var(--danger-ink)] border-[var(--danger-border)]"
                    }`}
                  >
                    {problem.difficulty}
                  </span>
                  <span
                    id="coding-hidden-count-badge"
                    className="inline-flex items-center gap-1 text-[11px] font-medium bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border border-[var(--border-hairline)] px-2 py-0.5 rounded-full"
                  >
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    {problem.hiddenTestCount} hidden tests
                  </span>
                </div>
              </div>

              <div className="text-sm text-[var(--ink-primary)] leading-relaxed whitespace-pre-line">
                {problem.statement}
              </div>

              {/* Examples (1-to-1 with every visible test run by "Run Examples") */}
              {(() => {
                const displayedExamples = problem.visibleTests.map((vt, idx) => {
                  const existing = problem.examples[idx];
                  if (existing) return existing;
                  return {
                    input: vt.args.map((a) => JSON.stringify(a)).join(", "),
                    output: JSON.stringify(vt.expected),
                    explanation: vt.description,
                  };
                });
                return (
                  <div className="space-y-2.5" id="coding-examples-section">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Examples ({displayedExamples.length})
                    </h3>
                    <div className="space-y-2.5">
                      {displayedExamples.map((ex, i) => (
                        <div
                          key={`ex-${i}`}
                          data-coding-example="true"
                          className="rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-hairline)] p-3 text-xs space-y-1 font-mono"
                        >
                          <p className="font-sans text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                            Example {i + 1}
                          </p>
                          <p>
                            <span className="font-semibold text-[var(--ink-secondary)]">
                              Input:{" "}
                            </span>
                            <span className="text-[var(--ink-primary)]">
                              {ex.input}
                            </span>
                          </p>
                          <p>
                            <span className="font-semibold text-[var(--ink-secondary)]">
                              Output:{" "}
                            </span>
                            <span className="text-[var(--ink-primary)]">
                              {ex.output}
                            </span>
                          </p>
                          {ex.explanation && (
                            <p className="font-sans text-[var(--ink-secondary)] pt-0.5">
                              {ex.explanation}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Constraints */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Constraints
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm text-[var(--ink-secondary)] font-mono">
                  {problem.constraints.map((c, idx) => (
                    <li key={`c-${idx}`}>{c}</li>
                  ))}
                </ul>
              </div>
            </section>

            {/* Tiered Progressive Hints */}
            <section
              id="coding-hints-panel"
              aria-labelledby="coding-hints-heading"
              className="ib-card p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Lightbulb
                    className="w-4 h-4 text-[var(--amber-ink)]"
                    aria-hidden="true"
                  />
                  <h2
                    id="coding-hints-heading"
                    className="text-sm font-semibold text-[var(--ink-primary)]"
                  >
                    Progressive Hints
                  </h2>
                </div>
                <span
                  id="coding-hints-count"
                  className="text-xs font-mono font-semibold text-[var(--amber-ink)] bg-[var(--amber-bg)] border border-[var(--amber-border)] px-2.5 py-0.5 rounded-full"
                >
                  {hintsRevealed.length} / 3 used
                </span>
              </div>

              <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                Each hint you reveal is recorded on your session and visibly
                affects your Approach and Problem Clarification rubric scores.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {HINT_TIER_META.map((tierMeta) => {
                  const revealed = hintsRevealed.find(
                    (h) => h.level === tierMeta.level
                  );
                  const prevRevealed =
                    tierMeta.level === 1 ||
                    hintsRevealed.some((h) => h.level === tierMeta.level - 1);
                  const isLoadingThis = isLoadingHintLevel === tierMeta.level;

                  return (
                    <button
                      key={tierMeta.level}
                      id={`coding-hint-btn-${tierMeta.level}`}
                      type="button"
                      disabled={
                        Boolean(revealed) ||
                        !prevRevealed ||
                        isLoadingHintLevel !== null ||
                        isSubmitting
                      }
                      onClick={() => void handleRevealHint(tierMeta.level)}
                      className={`text-left p-2.5 rounded-xl border text-xs transition-colors ${
                        revealed
                          ? "bg-[var(--amber-bg)]/60 border-[var(--amber-border)] text-[var(--amber-ink)] cursor-default"
                          : prevRevealed
                            ? "bg-white border-[var(--border-strong)] hover:border-[var(--accent-primary)] text-[var(--ink-primary)] cursor-pointer"
                            : "bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--ink-muted)] opacity-60 cursor-not-allowed"
                      }`}
                    >
                      <p className="font-semibold flex items-center gap-1.5">
                        {isLoadingThis && (
                          <Loader2
                            className="w-3 h-3 animate-spin"
                            aria-hidden="true"
                          />
                        )}
                        {tierMeta.label}
                      </p>
                      <p className="text-[11px] opacity-85 mt-0.5">
                        {revealed ? "Revealed" : tierMeta.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>

              {hintsRevealed.length > 0 && (
                <div className="space-y-2 pt-1">
                  {hintsRevealed.map((hint) => (
                    <div
                      key={hint.level}
                      id={`coding-hint-text-${hint.level}`}
                      className="rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)]/70 p-3 text-xs sm:text-sm text-[var(--amber-ink)] space-y-1"
                    >
                      <p className="font-semibold uppercase tracking-wider text-[11px]">
                        Hint {hint.level} (
                        {hint.tier === "nudge"
                          ? "Nudge"
                          : hint.tier === "approach"
                            ? "Approach"
                            : "Near-Solution"}
                        )
                      </p>
                      <p className="leading-relaxed">{hint.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Monaco Editor + Output Console + Interviewer Side Panel */}
          <div className="xl:col-span-7 space-y-5">
            {/* Monaco Python Editor Card */}
            <section
              id="coding-editor-card"
              aria-label="Python code editor"
              className="ib-card overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-[var(--ink-primary)]">
                    solution.py
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    Python 3 (Pyodide Web Worker, 5s timeout)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    id="coding-plain-editor-toggle"
                    type="button"
                    onClick={() => setUsePlainEditor((prev) => !prev)}
                    className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--accent-primary)] px-2 py-1 rounded-md cursor-pointer"
                  >
                    {usePlainEditor ? "Use Monaco Editor" : "Plain text editor"}
                  </button>

                  <button
                    id="coding-reset-button"
                    type="button"
                    onClick={() => handleCodeChange(problem.starterCode)}
                    disabled={isRunningCode || isSubmitting}
                    className="ib-btn-secondary !py-1.5 !px-2.5 text-xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Reset
                  </button>

                  <button
                    id="coding-run-button"
                    type="button"
                    onClick={() => void handleRunExamples()}
                    disabled={
                      isRunningCode ||
                      isSubmitting ||
                      pyodideState.status === "error"
                    }
                    className="ib-btn-primary !py-1.5 !px-3.5 text-xs"
                  >
                    {isRunningCode ? (
                      <>
                        <Loader2
                          className="w-3.5 h-3.5 animate-spin"
                          aria-hidden="true"
                        />
                        Running...
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        Run Examples
                      </>
                    )}
                  </button>
                </div>
              </div>

              {usePlainEditor ? (
                <textarea
                  id="coding-plain-textarea"
                  aria-label="Python solution editor"
                  value={code}
                  onChange={(e) => handleCodeChange(e.target.value)}
                  rows={14}
                  spellCheck={false}
                  className="w-full p-4 font-mono text-sm bg-white text-[var(--ink-primary)] focus:outline-none resize-y"
                />
              ) : (
                <div id="coding-monaco-container" className="h-[340px] w-full">
                  <MonacoEditor
                    height="340px"
                    defaultLanguage="python"
                    language="python"
                    value={code}
                    onChange={(val) => handleCodeChange(val ?? "")}
                    theme="vs"
                    options={{
                      minimap: { enabled: false },
                      fontSize: 14,
                      lineNumbers: "on",
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                      tabSize: 4,
                      insertSpaces: true,
                      wordWrap: "on",
                      padding: { top: 12, bottom: 12 },
                    }}
                  />
                </div>
              )}

              {/* Execution Console: stdout, errors, per-test pass/fail */}
              <div
                id="coding-output-console"
                className="border-t border-[var(--border-hairline)] bg-[#fafafa] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                    Test &amp; Console Output
                  </div>
                  {visibleResults.length > 0 && (
                    <span
                      id="coding-visible-summary"
                      className={`text-xs font-mono font-semibold px-2 py-0.5 rounded-full ${
                        visiblePassedCount === visibleResults.length
                          ? "bg-[#edf7f0] text-[#166534]"
                          : "bg-[var(--amber-bg)] text-[var(--amber-ink)]"
                      }`}
                    >
                      Visible examples: {visiblePassedCount}/
                      {visibleResults.length} passed
                    </span>
                  )}
                </div>

                {runError && (
                  <div
                    id="coding-run-error"
                    role="alert"
                    className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs font-mono text-[var(--danger-ink)] whitespace-pre-wrap"
                  >
                    {runError}
                  </div>
                )}

                {stdout && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      stdout
                    </p>
                    <pre
                      id="coding-stdout"
                      className="rounded-lg bg-[#18181b] text-[#f4f4f5] p-3 text-xs font-mono overflow-x-auto max-h-32"
                    >
                      {stdout}
                    </pre>
                  </div>
                )}

                {visibleResults.length > 0 ? (
                  <ul id="coding-test-results" className="space-y-2">
                    {visibleResults.map((res) => (
                      <li
                        key={res.testId}
                        className={`rounded-lg border p-2.5 text-xs flex flex-col gap-1 ${
                          res.passed
                            ? "bg-[#edf7f0] border-[#bbf7d0] text-[#166534]"
                            : "bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-ink)]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            {res.passed ? (
                              <CheckCircle2
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                            ) : (
                              <XCircle
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                            )}
                            {res.description}
                          </span>
                          <span className="font-mono">
                            {res.passed ? "PASS" : "FAIL"}
                          </span>
                        </div>
                        {!res.passed && (
                          <div className="font-mono text-[11px] opacity-95 pl-5">
                            {res.error ? (
                              <span>{res.error}</span>
                            ) : (
                              <span>
                                Expected {res.expected}, got {res.actual}
                              </span>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  !runError && (
                    <p className="text-xs text-[var(--ink-muted)]">
                      Click <strong>Run Examples</strong> to execute your Python
                      code against the {problem.visibleTests.length} visible
                      examples, or <strong>Submit &amp; Score</strong> to run
                      all {problem.hiddenTestCount} hidden tests and get rubric
                      feedback.
                    </p>
                  )
                )}
              </div>
            </section>

            {/* Technical Interviewer Side Panel (Text + Voice via Phase 3 VoiceProvider) */}
            <section
              id="coding-interviewer-panel"
              aria-labelledby="coding-interviewer-heading"
              className="ib-card p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-primary)] inline-flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h2
                      id="coding-interviewer-heading"
                      className="text-sm font-semibold text-[var(--ink-primary)]"
                    >
                      Interviewer Side Panel
                    </h2>
                    <p className="text-xs text-[var(--ink-muted)]">
                      Explain your approach, trade-offs, and complexity as you
                      code.
                    </p>
                  </div>
                </div>

                {/* Text / Voice Toggle */}
                <div
                  role="group"
                  aria-label="Interviewer chat input mode"
                  className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-xs"
                >
                  <button
                    id="coding-chat-mode-text"
                    type="button"
                    onClick={() => setChatMode("text")}
                    aria-pressed={chatMode === "text"}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                      chatMode === "text"
                        ? "bg-white text-[var(--ink-primary)] shadow-2xs"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
                    Text
                  </button>
                  <button
                    id="coding-chat-mode-voice"
                    type="button"
                    onClick={() => {
                      lastSpokenIdRef.current = null;
                      setPreferChatTextFallback(false);
                      setChatMode("voice");
                    }}
                    aria-pressed={chatMode === "voice"}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                      chatMode === "voice"
                        ? "bg-white text-[var(--accent-primary)] shadow-2xs"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                    Voice
                  </button>
                </div>
              </div>

              {/* Chat Transcript Log */}
              <div
                id="coding-chat-transcript"
                role="log"
                aria-live="polite"
                className="space-y-3 max-h-[240px] overflow-y-auto pr-1"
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
                      <span className="text-[11px] font-medium text-[var(--ink-muted)] mb-0.5">
                        {isInterviewer
                          ? "Technical Interviewer"
                          : entry.inputMethod === "voice"
                            ? "You (Voice)"
                            : "You"}
                      </span>
                      <div
                        className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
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
                {isChatThinking && (
                  <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                    <Loader2
                      className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <span>Interviewer is reviewing your code and explanation...</span>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Voice Controls inside Coding Side Panel */}
              {chatMode === "voice" && (
                <div className="space-y-3 border-t border-[var(--border-hairline)] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--ink-secondary)]">
                      {voiceState === "listening"
                        ? "Listening to your mic..."
                        : voiceState === "speaking"
                          ? "Interviewer speaking..."
                          : "Voice explanation active"}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        id="coding-voice-repeat"
                        type="button"
                        onClick={handleRepeatInterviewer}
                        className="ib-btn-secondary !py-1 !px-2.5 text-xs"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        Repeat
                      </button>
                      <button
                        id="coding-voice-mute"
                        type="button"
                        onClick={() => {
                          const next = !isMuted;
                          setIsMuted(next);
                          isMutedRef.current = next;
                          if (next) voiceProviderRef.current?.stopSpeaking();
                        }}
                        className="ib-btn-secondary !py-1 !px-2.5 text-xs"
                      >
                        {isMuted ? (
                          <VolumeX className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <Volume2 className="w-3 h-3" aria-hidden="true" />
                        )}
                        {isMuted ? "Unmute" : "Mute"}
                      </button>
                    </div>
                  </div>

                  {showVoiceTextFallback ? (
                    <div
                      id="coding-voice-fallback-banner"
                      role="alert"
                      className="rounded-xl border border-[var(--amber-border)] bg-[var(--amber-bg)] p-3 text-xs text-[var(--amber-ink)] space-y-1"
                    >
                      <p className="font-semibold">
                        {!voiceCapabilities.sttSupported ||
                        voiceError?.code === "stt_unsupported"
                          ? "Browser speech recognition is unavailable here"
                          : "Using typed explanation fallback"}
                      </p>
                      <p>
                        {voiceError?.message || SUPPORTED_STT_BROWSERS_NOTE}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div
                        id="coding-voice-transcript"
                        aria-live="polite"
                        className="min-h-[60px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 p-3 text-xs sm:text-sm"
                      >
                        {combinedVoiceAnswer ? (
                          <p className="text-[var(--ink-primary)]">
                            {voiceFinalText}
                            {voiceFinalText && voiceInterimText ? " " : ""}
                            {voiceInterimText && (
                              <span className="italic text-[var(--ink-muted)]">
                                {voiceInterimText}
                              </span>
                            )}
                          </p>
                        ) : (
                          <p className="text-[var(--ink-muted)]">
                            Click Start Speaking to explain your approach out
                            loud, then click &quot;I&apos;m done answering&quot;.
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            id="coding-voice-mic-toggle"
                            type="button"
                            onClick={handleVoiceMicToggle}
                            disabled={isChatThinking || isSubmitting}
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg cursor-pointer ${
                              voiceState === "listening"
                                ? "bg-[#dc2626] text-white"
                                : "bg-white border border-[var(--border-strong)] text-[var(--ink-primary)]"
                            }`}
                          >
                            {voiceState === "listening" ? (
                              <>
                                <Square
                                  className="w-3 h-3 fill-current"
                                  aria-hidden="true"
                                />
                                Pause Mic
                              </>
                            ) : (
                              <>
                                <Mic
                                  className="w-3.5 h-3.5 text-[var(--accent-primary)]"
                                  aria-hidden="true"
                                />
                                Start Speaking
                              </>
                            )}
                          </button>

                          {combinedVoiceAnswer && (
                            <button
                              type="button"
                              onClick={() => {
                                voiceProviderRef.current?.resetTranscript();
                                setVoiceFinalText("");
                                setVoiceInterimText("");
                              }}
                              className="ib-btn-secondary !py-1.5 !px-2.5 text-xs"
                            >
                              <MicOff className="w-3 h-3" aria-hidden="true" />
                              Clear
                            </button>
                          )}

                          <button
                            id="coding-voice-switch-to-text"
                            type="button"
                            onClick={() => setPreferChatTextFallback(true)}
                            disabled={isChatThinking || isSubmitting}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-white border border-[var(--border-strong)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Keyboard className="w-3.5 h-3.5 text-[var(--ink-secondary)]" aria-hidden="true" />
                            Type answer instead
                          </button>
                        </div>

                        <button
                          id="coding-voice-done"
                          type="button"
                          onClick={handleVoiceDoneAnswering}
                          disabled={
                            !combinedVoiceAnswer ||
                            isChatThinking ||
                            isSubmitting
                          }
                          className="ib-btn-primary !py-1.5 !px-3 text-xs"
                        >
                          I&apos;m done answering
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="flex items-start gap-1.5 text-[11px] text-[var(--ink-muted)]">
                    <Shield className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Browser speech recognition may send microphone audio to
                      your browser vendor. Switch to typed explanations anytime.
                    </span>
                  </p>
                </div>
              )}

              {/* Text Chat Input (primary in Text mode, fallback in Voice mode) */}
              {(chatMode === "text" || showVoiceTextFallback) && (
                <form
                  id="coding-chat-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendChatMessage(chatDraft, "text");
                  }}
                  className="space-y-2 border-t border-[var(--border-hairline)] pt-3"
                >
                  <div className="flex flex-col sm:flex-row gap-2">
                    <label htmlFor="coding-chat-input" className="sr-only">
                      Explain your thinking to the interviewer
                    </label>
                    <textarea
                      id="coding-chat-input"
                      rows={2}
                      placeholder="Explain your approach, ask a clarifying question, or discuss time/space complexity..."
                      value={chatDraft}
                      onChange={(e) => setChatDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          void sendChatMessage(chatDraft, "text");
                        }
                      }}
                      disabled={isChatThinking || isSubmitting}
                      className="ib-input resize-none flex-1 text-sm"
                    />
                    <button
                      id="coding-chat-send"
                      type="submit"
                      disabled={
                        !chatDraft.trim() || isChatThinking || isSubmitting
                      }
                      className="ib-btn-primary self-end shrink-0"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                      Send
                    </button>
                  </div>
                  <p
                    id="coding-chat-keyboard-hint"
                    className="text-[11px] text-[var(--ink-muted)]"
                  >
                    Press{" "}
                    <kbd className="font-mono px-1 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                      Enter
                    </kbd>{" "}
                    to send,{" "}
                    <kbd className="font-mono px-1 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                      Shift+Enter
                    </kbd>{" "}
                    for a new line.
                  </p>
                </form>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
