/**
 * Provider-agnostic voice interface for InterBuddy (Phase 3).
 *
 * v1 ships with WebSpeechVoiceProvider (browser SpeechSynthesis + SpeechRecognition).
 * Replacing browser speech with the Gemini Live API later only requires implementing
 * GeminiLiveVoiceProvider against this interface and returning it from
 * `createVoiceProvider()` in `src/lib/voice/index.ts`.
 */

export type MicPermissionState = "granted" | "denied" | "prompt" | "unknown";

export type VoiceLifecycleState =
  | "idle"
  | "speaking"
  | "listening"
  | "error";

export type VoiceErrorCode =
  | "mic_denied"
  | "stt_unsupported"
  | "tts_unsupported"
  | "no_speech"
  | "audio_capture"
  | "network"
  | "unknown";

export interface VoiceCapabilities {
  /** Whether text-to-speech playback is available in this browser. */
  ttsSupported: boolean;
  /** Whether speech-to-text microphone recognition is available in this browser. */
  sttSupported: boolean;
  /** Best-effort microphone permission status (when Permissions API is supported). */
  micPermission: MicPermissionState;
  /** Human-readable browser compatibility summary. */
  supportedBrowsersNote: string;
}

export interface VoiceOption {
  id: string;
  name: string;
  lang: string;
  isDefault?: boolean;
}

export interface SpeakOptions {
  rate?: number;
  voiceId?: string;
  lang?: string;
}

export type VoiceEvent =
  | {
      type: "state";
      state: VoiceLifecycleState;
    }
  | {
      type: "caption";
      text: string;
      spokenCharIndex: number;
      speaking: boolean;
    }
  | {
      type: "transcript";
      finalText: string;
      interimText: string;
      combinedText: string;
    }
  | {
      type: "voices";
      voices: VoiceOption[];
    }
  | {
      type: "error";
      code: VoiceErrorCode;
      message: string;
      recoverable: boolean;
    };

export type VoiceEventHandler = (event: VoiceEvent) => void;

export interface VoiceProvider {
  readonly providerId: string;

  /** Synchronous capability snapshot safe to call during browser mount. */
  getCapabilitiesSync(): VoiceCapabilities;

  /** Async capability check that also inspects microphone permission when supported. */
  getCapabilities(): Promise<VoiceCapabilities>;

  /** Available TTS voices (may populate asynchronously after voiceschanged). */
  getVoices(): VoiceOption[];

  /** Speaks interviewer text aloud while emitting synchronized caption events. */
  speak(text: string, options?: SpeakOptions): Promise<void>;

  /** Immediately cancels any active TTS playback. */
  stopSpeaking(): void;

  /**
   * Starts listening via microphone, streaming interim and final transcript events.
   * Keeps listening across brief pauses until `stopListening()` is explicitly called.
   */
  startListening(): Promise<void>;

  /** Stops microphone listening without discarding the captured transcript. */
  stopListening(): void;

  /** Clears the provider's accumulated final/interim transcript buffer. */
  resetTranscript(): void;

  /** Subscribes to unified voice events and returns an unsubscribe function. */
  onEvent(handler: VoiceEventHandler): () => void;

  /** Releases active audio, recognition handles, and event listeners. */
  dispose(): void;
}
