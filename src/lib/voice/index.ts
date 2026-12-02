import type { VoiceProvider } from "@/lib/voice/types";
import { WebSpeechVoiceProvider } from "@/lib/voice/web-speech";

export type {
  MicPermissionState,
  SpeakOptions,
  VoiceCapabilities,
  VoiceErrorCode,
  VoiceEvent,
  VoiceEventHandler,
  VoiceLifecycleState,
  VoiceOption,
  VoiceProvider,
} from "@/lib/voice/types";
export {
  SUPPORTED_STT_BROWSERS_NOTE,
  WebSpeechVoiceProvider,
} from "@/lib/voice/web-speech";

/**
 * Single factory swap point for InterBuddy's voice layer.
 * To migrate to Gemini Live API later, return `new GeminiLiveVoiceProvider()` here
 * without changing any interview UI components.
 */
export function createVoiceProvider(): VoiceProvider {
  return new WebSpeechVoiceProvider();
}
