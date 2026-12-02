import type {
  MicPermissionState,
  SpeakOptions,
  VoiceCapabilities,
  VoiceErrorCode,
  VoiceEvent,
  VoiceEventHandler,
  VoiceOption,
  VoiceProvider,
} from "@/lib/voice/types";

/**
 * Minimal browser SpeechRecognition type definitions so TypeScript compiles
 * cleanly across DOM lib versions without relying on non-standard globals.
 */
interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionConstructorLike = new () => SpeechRecognitionInstanceLike;

interface SpeechWindow extends Window {
  SpeechRecognition?: SpeechRecognitionConstructorLike;
  webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
}

export const SUPPORTED_STT_BROWSERS_NOTE =
  "Browser speech recognition works in Chrome, Edge, and Safari (not currently supported in Firefox).";

function getSpeechRecognitionCtor(): SpeechRecognitionConstructorLike | null {
  if (typeof window === "undefined") return null;
  const w = window as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function hasSpeechSynthesis(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.speechSynthesis !== "undefined" &&
    typeof window.SpeechSynthesisUtterance !== "undefined"
  );
}

function joinTranscriptParts(finalText: string, interimText: string): string {
  const f = finalText.trim();
  const i = interimText.trim();
  if (f && i) return `${f} ${i}`;
  return f || i;
}

export class WebSpeechVoiceProvider implements VoiceProvider {
  readonly providerId = "web-speech-api";

  private listeners = new Set<VoiceEventHandler>();
  private recognition: SpeechRecognitionInstanceLike | null = null;
  private wantsListening = false;
  private isListeningActive = false;
  private isSpeakingActive = false;
  private isDisposed = false;

  private finalTranscript = "";
  private interimTranscript = "";
  private micPermission: MicPermissionState = "unknown";
  private speakRequestId = 0;

  private handleVoicesChangedBound: (() => void) | null = null;

  constructor() {
    if (hasSpeechSynthesis()) {
      this.handleVoicesChangedBound = () => {
        if (!this.isDisposed) {
          this.emit({ type: "voices", voices: this.getVoices() });
        }
      };
      try {
        window.speechSynthesis.addEventListener?.(
          "voiceschanged",
          this.handleVoicesChangedBound
        );
      } catch {
        // Some browsers only support onvoiceschanged assignment; ignore if addEventListener fails.
      }
    }
  }

  private emit(event: VoiceEvent): void {
    if (this.isDisposed) return;
    for (const handler of this.listeners) {
      try {
        handler(event);
      } catch {
        // Never allow a subscriber exception to break voice lifecycle.
      }
    }
  }

  onEvent(handler: VoiceEventHandler): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }

  getCapabilitiesSync(): VoiceCapabilities {
    return {
      ttsSupported: hasSpeechSynthesis(),
      sttSupported: getSpeechRecognitionCtor() !== null,
      micPermission: this.micPermission,
      supportedBrowsersNote: SUPPORTED_STT_BROWSERS_NOTE,
    };
  }

  async getCapabilities(): Promise<VoiceCapabilities> {
    if (
      typeof navigator !== "undefined" &&
      navigator.permissions &&
      typeof navigator.permissions.query === "function"
    ) {
      try {
        const status = await navigator.permissions.query({
          name: "microphone" as PermissionName,
        });
        if (
          status.state === "granted" ||
          status.state === "denied" ||
          status.state === "prompt"
        ) {
          this.micPermission = status.state;
        }
      } catch {
        // Safari and some browsers do not support microphone in Permissions API.
      }
    }
    return this.getCapabilitiesSync();
  }

  getVoices(): VoiceOption[] {
    if (!hasSpeechSynthesis()) return [];
    try {
      const raw = window.speechSynthesis.getVoices() ?? [];
      return raw
        .filter((v) => Boolean(v.name))
        .map((v, idx) => ({
          id: v.voiceURI || `${v.name}-${idx}`,
          name: v.name,
          lang: v.lang || "en-US",
          isDefault: Boolean(v.default),
        }));
    } catch {
      return [];
    }
  }

  async speak(text: string, options?: SpeakOptions): Promise<void> {
    const cleanText = text.trim();
    if (!cleanText || this.isDisposed) return;

    this.stopSpeaking();

    if (!hasSpeechSynthesis()) {
      this.emit({
        type: "caption",
        text: cleanText,
        spokenCharIndex: cleanText.length,
        speaking: false,
      });
      this.emit({
        type: "error",
        code: "tts_unsupported",
        message:
          "Spoken audio playback is not supported in this browser. Read the live captions above to follow along.",
        recoverable: true,
      });
      return;
    }

    const requestId = ++this.speakRequestId;

    await new Promise<void>((resolve) => {
      const utterance = new window.SpeechSynthesisUtterance(cleanText);
      utterance.lang = options?.lang || "en-US";
      utterance.rate =
        options?.rate && options.rate >= 0.5 && options.rate <= 2
          ? options.rate
          : 1.0;

      if (options?.voiceId) {
        try {
          const allVoices = window.speechSynthesis.getVoices() ?? [];
          const match = allVoices.find(
            (v) => v.voiceURI === options.voiceId || v.name === options.voiceId
          );
          if (match) {
            utterance.voice = match;
          }
        } catch {
          // Proceed with browser default voice.
        }
      }

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (requestId === this.speakRequestId) {
          this.isSpeakingActive = false;
          this.emit({
            type: "caption",
            text: cleanText,
            spokenCharIndex: cleanText.length,
            speaking: false,
          });
          if (!this.isListeningActive) {
            this.emit({ type: "state", state: "idle" });
          }
        }
        resolve();
      };

      utterance.onstart = () => {
        if (requestId !== this.speakRequestId) return;
        this.isSpeakingActive = true;
        this.emit({ type: "state", state: "speaking" });
        this.emit({
          type: "caption",
          text: cleanText,
          spokenCharIndex: 0,
          speaking: true,
        });
      };

      utterance.onboundary = (event: SpeechSynthesisEvent) => {
        if (requestId !== this.speakRequestId) return;
        const charIdx =
          typeof event.charIndex === "number" ? event.charIndex : 0;
        this.emit({
          type: "caption",
          text: cleanText,
          spokenCharIndex: charIdx,
          speaking: true,
        });
      };

      utterance.onend = () => finish();
      utterance.onerror = () => finish();

      this.isSpeakingActive = true;
      this.emit({ type: "state", state: "speaking" });
      this.emit({
        type: "caption",
        text: cleanText,
        spokenCharIndex: 0,
        speaking: true,
      });

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        finish();
      }
    });
  }

  stopSpeaking(): void {
    this.speakRequestId += 1;
    this.isSpeakingActive = false;
    if (hasSpeechSynthesis()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel errors.
      }
    }
    if (!this.isListeningActive) {
      this.emit({ type: "state", state: "idle" });
    }
  }

  resetTranscript(): void {
    this.finalTranscript = "";
    this.interimTranscript = "";
    this.emit({
      type: "transcript",
      finalText: "",
      interimText: "",
      combinedText: "",
    });
  }

  async startListening(): Promise<void> {
    if (this.isDisposed) return;

    // Never record interviewer TTS playback into the user's mic.
    if (this.isSpeakingActive) {
      this.stopSpeaking();
    }

    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      this.emit({ type: "state", state: "error" });
      this.emit({
        type: "error",
        code: "stt_unsupported",
        message: `Your browser does not support built-in speech recognition. ${SUPPORTED_STT_BROWSERS_NOTE} You can keep practicing right away using the text answer box below.`,
        recoverable: true,
      });
      return;
    }

    this.wantsListening = true;
    this.startRecognitionSession(RecognitionCtor);
  }

  private startRecognitionSession(
    RecognitionCtor: SpeechRecognitionConstructorLike
  ): void {
    if (this.isDisposed || !this.wantsListening) return;

    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.onerror = null;
        this.recognition.onresult = null;
        this.recognition.stop();
      } catch {
        // Ignore stop errors on stale instance.
      }
    }

    const recognition = new RecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    this.recognition = recognition;

    recognition.onstart = () => {
      if (this.isDisposed) return;
      this.isListeningActive = true;
      this.micPermission = "granted";
      this.emit({ type: "state", state: "listening" });
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (this.isDisposed) return;
      let newlyFinalized = "";
      let liveInterim = "";

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = result?.[0]?.transcript ?? "";
        if (!piece) continue;
        if (result.isFinal) {
          newlyFinalized += `${piece} `;
        } else {
          liveInterim += piece;
        }
      }

      if (newlyFinalized.trim()) {
        this.finalTranscript = joinTranscriptParts(
          this.finalTranscript,
          newlyFinalized
        );
      }
      this.interimTranscript = liveInterim.trim();

      this.emit({
        type: "transcript",
        finalText: this.finalTranscript,
        interimText: this.interimTranscript,
        combinedText: joinTranscriptParts(
          this.finalTranscript,
          this.interimTranscript
        ),
      });
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (this.isDisposed) return;
      const rawCode = (event?.error || "unknown").toLowerCase();

      let code: VoiceErrorCode = "unknown";
      let message =
        "Microphone speech recognition encountered an error. You can retry the mic or type your answer below.";
      let stopFurtherListening = true;

      if (rawCode === "not-allowed" || rawCode === "service-not-allowed") {
        code = "mic_denied";
        this.micPermission = "denied";
        message =
          "Microphone access was blocked or denied. Enable microphone permission in your browser site settings to use voice, or continue seamlessly with the text answer box below.";
      } else if (rawCode === "audio-capture") {
        code = "audio_capture";
        message =
          "No working microphone was detected. Check your audio input device or type your answer below.";
      } else if (rawCode === "no-speech") {
        code = "no_speech";
        message =
          "No speech was detected for a moment. Keep speaking or click \"I'm done answering\" when you finish.";
        stopFurtherListening = false;
      } else if (rawCode === "network") {
        code = "network";
        message =
          "Your browser's speech recognition service could not be reached over the network. You can retry the mic or type your answer below.";
      } else if (rawCode === "aborted") {
        return;
      }

      if (stopFurtherListening) {
        this.wantsListening = false;
        this.isListeningActive = false;
        this.emit({ type: "state", state: "error" });
      }

      this.emit({
        type: "error",
        code,
        message,
        recoverable: true,
      });
    };

    recognition.onend = () => {
      if (this.isDisposed) return;

      // Commit any trailing interim text before restarting or finishing.
      if (this.interimTranscript.trim()) {
        this.finalTranscript = joinTranscriptParts(
          this.finalTranscript,
          this.interimTranscript
        );
        this.interimTranscript = "";
        this.emit({
          type: "transcript",
          finalText: this.finalTranscript,
          interimText: "",
          combinedText: this.finalTranscript,
        });
      }

      this.isListeningActive = false;

      // Browsers often stop SpeechRecognition after a pause even when continuous=true.
      // Because the user controls completion via "I'm done answering", restart smoothly
      // if they have not stopped listening yet.
      if (this.wantsListening) {
        try {
          recognition.start();
          return;
        } catch {
          // Fall through to idle if browser rejects immediate restart.
          this.wantsListening = false;
        }
      }

      if (!this.isSpeakingActive) {
        this.emit({ type: "state", state: "idle" });
      }
    };

    try {
      recognition.start();
    } catch {
      this.wantsListening = false;
      this.isListeningActive = false;
      this.emit({ type: "state", state: "error" });
      this.emit({
        type: "error",
        code: "unknown",
        message:
          "Could not start microphone recognition. You can try again or type your answer below.",
        recoverable: true,
      });
    }
  }

  stopListening(): void {
    this.wantsListening = false;
    this.isListeningActive = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore stop errors if already stopped.
      }
    }
    if (!this.isSpeakingActive) {
      this.emit({ type: "state", state: "idle" });
    }
  }

  dispose(): void {
    this.isDisposed = true;
    this.wantsListening = false;
    this.isListeningActive = false;
    this.isSpeakingActive = false;

    if (hasSpeechSynthesis()) {
      try {
        window.speechSynthesis.cancel();
        if (this.handleVoicesChangedBound) {
          window.speechSynthesis.removeEventListener?.(
            "voiceschanged",
            this.handleVoicesChangedBound
          );
        }
      } catch {
        // Ignore cleanup errors.
      }
    }

    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.onerror = null;
        this.recognition.onresult = null;
        this.recognition.abort?.();
        this.recognition.stop();
      } catch {
        // Ignore cleanup errors.
      }
      this.recognition = null;
    }

    this.listeners.clear();
  }
}
