/**
 * Opt-in sample-data mode for reviewing the UI walkthrough without a Gemini API key.
 * Strictly OFF by default. Only enabled when INTERBUDDY_SAMPLE_MODE=1 is set on the server.
 */
export function isSampleModeEnabled(): boolean {
  return process.env.INTERBUDDY_SAMPLE_MODE === "1";
}
