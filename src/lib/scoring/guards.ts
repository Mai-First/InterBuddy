import {
  type InterviewFeedback,
  type InterviewIntake,
  type RubricType,
  type TranscriptEntry,
} from "@/lib/types/interview";
import { BEHAVIORAL_CRITERIA } from "@/prompts/scoring-behavioral";
import { TECHNICAL_CRITERIA } from "@/prompts/scoring-technical";

/**
 * Deterministic server-side scoring guards.
 *
 * Ensures empty, ultra-short / one-word, or non-language keyboard-mash answers
 * always receive 1/4 on every criterion with an explicit rationale, without
 * relying on the LLM to catch degenerate input.
 */

const COMMON_ENGLISH_ANCHORS = new Set([
  "i",
  "me",
  "my",
  "we",
  "our",
  "us",
  "you",
  "the",
  "a",
  "an",
  "to",
  "of",
  "in",
  "on",
  "for",
  "and",
  "or",
  "but",
  "so",
  "with",
  "that",
  "this",
  "it",
  "was",
  "is",
  "are",
  "were",
  "be",
  "been",
  "had",
  "have",
  "has",
  "did",
  "do",
  "does",
  "at",
  "by",
  "from",
  "as",
  "not",
  "if",
  "when",
  "while",
  "where",
  "what",
  "which",
  "who",
  "how",
  "why",
  "because",
  "about",
  "into",
  "over",
  "after",
  "before",
  "during",
  "then",
  "than",
  "also",
  "just",
  "more",
  "most",
  "very",
  "can",
  "could",
  "would",
  "should",
  "will",
  "there",
  "their",
  "they",
  "them",
  "he",
  "she",
  "his",
  "her",
  "all",
  "one",
  "two",
  "first",
  "last",
  "new",
  "work",
  "worked",
  "working",
  "project",
  "team",
  "built",
  "build",
  "made",
  "make",
  "used",
  "use",
  "using",
  "system",
  "service",
  "code",
  "data",
  "time",
  "user",
  "users",
  "issue",
  "problem",
  "solution",
  "result",
  "impact",
  "api",
  "bug",
  "fix",
  "fixed",
  "test",
  "design",
  "lead",
  "led",
  "helped",
  "wrote",
  "created",
  "implemented",
  "improved",
  "reduced",
  "increased",
  "shipped",
  "launched",
  "manager",
  "engineer",
  "company",
  "role",
  "internship",
  "good",
  "well",
  "went",
  "yes",
  "no",
  "not",
  "sure",
  "think",
  "like",
]);

const KEYBOARD_MASH_PATTERNS = [
  /asdf/i,
  /sdfg/i,
  /dfgh/i,
  /fghj/i,
  /ghjk/i,
  /hjkl/i,
  /qwer/i,
  /wert/i,
  /erty/i,
  /rtyu/i,
  /tyui/i,
  /yuio/i,
  /uiop/i,
  /zxcv/i,
  /xcvb/i,
  /cvbn/i,
  /vbnm/i,
  /jkl;/i,
  /fjdk/i,
  /dksj/i,
  /ksjf/i,
  /lksd/i,
];

export type GuardTriggerReason = "empty_or_too_short" | "non_language_gibberish";

export interface GuardDetection {
  reason: GuardTriggerReason;
  explanation: string;
  excerpt: string;
}

function hasLongConsonantCluster(word: string): boolean {
  // 5+ consecutive ASCII consonants (excluding y) is very rare in English words
  return /[bcdfghjklmnpqrstvwxz]{5,}/i.test(word);
}

function hasExcessiveCharRepetition(text: string): boolean {
  // e.g. "aaaaaa" or "hhhhhh"
  return /(.)\1{4,}/.test(text);
}

/**
 * Detects empty, untouched starter code, or trivial stub Python code
 * (only def signature, docstrings, comments, pass, ..., or bare literal returns).
 */
export function isTrivialOrEmptyPythonCode(
  code?: string,
  starterCode?: string
): boolean {
  if (!code || !code.trim()) return true;
  if (starterCode && code.trim() === starterCode.trim()) return true;

  // Strip triple-quoted docstrings
  const stripped = code
    .replace(/"""[\s\S]*?"""/g, "")
    .replace(/'''[\s\S]*?'''/g, "");

  // Process remaining lines: strip comments, blank lines, def headers, and trivial stub bodies
  const substantiveLines = stripped
    .split("\n")
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter((line) => {
      if (!line) return false;
      if (/^def\s+[a-zA-Z_][a-zA-Z0-9_]*\s*\(/.test(line)) return false;
      if (/^class\s+[a-zA-Z_][a-zA-Z0-9_]*\s*[:(]/.test(line)) return false;
      if (/^(pass|\.\.\.)$/.test(line)) return false;
      if (
        /^return(\s+(None|0|1|-1|""|''|\[\]|\{\}|False|True))?$/.test(line)
      ) {
        return false;
      }
      return true;
    });

  return substantiveLines.length === 0;
}

export function detectDegenerateCandidateResponse(params: {
  transcript: TranscriptEntry[];
  code?: string;
  starterCode?: string;
}): GuardDetection | null {
  const { transcript, code, starterCode } = params;
  const hasMeaningfulCode =
    code !== undefined && !isTrivialOrEmptyPythonCode(code, starterCode);
  if (hasMeaningfulCode) {
    return null;
  }

  const candidateTurns = transcript
    .filter((t) => t.role === "candidate")
    .map((t) => t.text.trim())
    .filter(Boolean);

  const combined = candidateTurns.join(" ").trim();
  const excerpt =
    combined.length > 120
      ? `${combined.slice(0, 117)}...`
      : combined ||
        (code !== undefined
          ? (code.trim().slice(0, 110) || "(empty Python editor)")
          : "(no substantive answer provided)");

  const nonWhitespace = combined.replace(/\s+/g, "");
  const wordTokens = combined.match(/[A-Za-z0-9']+/g) ?? [];
  const alphaWords = combined.match(/[A-Za-z]+/g) ?? [];

  // 1. Empty, one-word, or extremely short response (< 5 words or < 18 non-space chars)
  //    AND no meaningful Python implementation.
  if (
    candidateTurns.length === 0 ||
    wordTokens.length < 5 ||
    nonWhitespace.length < 18
  ) {
    return {
      reason: "empty_or_too_short",
      explanation:
        code !== undefined
          ? "Your Python editor contained only empty or trivial starter code with no substantive verbal or written explanation."
          : `Your response contained only ${wordTokens.length} word${wordTokens.length === 1 ? "" : "s"} (${nonWhitespace.length} characters), which is far too brief to demonstrate any interview signal.`,
      excerpt,
    };
  }

  // 2. Mostly non-alphabetic symbols/digits
  const alphaCharCount = (combined.match(/[A-Za-z]/g) ?? []).length;
  if (alphaCharCount / Math.max(nonWhitespace.length, 1) < 0.45) {
    return {
      reason: "non_language_gibberish",
      explanation:
        "The response consisted mostly of symbols or digits rather than coherent spoken/written language.",
      excerpt,
    };
  }

  // 3. Keyboard-mash / non-language gibberish heuristics
  const lowerWords = alphaWords.map((w) => w.toLowerCase());
  const anchorHits = lowerWords.filter((w) =>
    COMMON_ENGLISH_ANCHORS.has(w)
  ).length;
  const anchorRatio = anchorHits / Math.max(lowerWords.length, 1);

  const vowelCount = (combined.match(/[aeiouyAEIOUY]/g) ?? []).length;
  const vowelRatio = vowelCount / Math.max(alphaCharCount, 1);

  const longAlphaWords = lowerWords.filter((w) => w.length >= 4);
  const vowellessLongWords = longAlphaWords.filter(
    (w) => !/[aeiouy]/.test(w)
  ).length;
  const consonantClusterWords = longAlphaWords.filter((w) =>
    hasLongConsonantCluster(w)
  ).length;

  const mashPatternHits = KEYBOARD_MASH_PATTERNS.filter((re) =>
    re.test(combined)
  ).length;

  const uniqueLower = new Set(lowerWords);
  const repeatedWordSpam =
    lowerWords.length >= 6 && uniqueLower.size <= 2 && anchorHits === 0;

  const isGibberish =
    (mashPatternHits >= 2 && anchorRatio < 0.15) ||
    (vowelRatio < 0.17 && anchorRatio < 0.15) ||
    (longAlphaWords.length >= 3 &&
      (vowellessLongWords + consonantClusterWords) / longAlphaWords.length >=
        0.5 &&
      anchorRatio < 0.15) ||
    (anchorHits === 0 &&
      lowerWords.length >= 5 &&
      (hasExcessiveCharRepetition(combined) ||
        vowelRatio < 0.24 ||
        consonantClusterWords >= 1 ||
        mashPatternHits >= 1)) ||
    repeatedWordSpam;

  if (isGibberish) {
    return {
      reason: "non_language_gibberish",
      explanation:
        "The response appeared to be non-language or keyboard-mash text rather than a coherent answer to the interview question.",
      excerpt,
    };
  }

  return null;
}

export function buildDeterministicFloorFeedback(params: {
  intake: InterviewIntake;
  rubricType: RubricType;
  transcript: TranscriptEntry[];
  detection: GuardDetection;
  isCodingSession?: boolean;
  hintsRevealedCount?: number;
  hiddenTestsPassed?: number;
  hiddenTestsTotal?: number;
}): InterviewFeedback {
  const {
    intake,
    rubricType,
    transcript,
    detection,
    isCodingSession,
    hintsRevealedCount,
    hiddenTestsPassed,
    hiddenTestsTotal,
  } = params;

  const canonicalCriteria =
    rubricType === "technical" ? TECHNICAL_CRITERIA : BEHAVIORAL_CRITERIA;

  const firstQuestion =
    transcript.find((t) => t.role === "interviewer")?.text ??
    (isCodingSession ? "Coding problem" : "Interview question");

  const isGibberish = detection.reason === "non_language_gibberish";

  const criteria = canonicalCriteria.map((c) => ({
    id: c.id,
    name: c.name,
    score: 1,
    rationale: isGibberish
      ? `You scored 1/4 for ${c.name}: ${detection.explanation} ${isCodingSession ? "Try working through the problem with real code and a clear explanation." : "Try answering Question 1 with a real, concrete example."}`
      : `You scored 1/4 for ${c.name}: ${detection.explanation} ${isCodingSession ? "Write a working solution for the problem and explain your approach and complexity in this session." : "Share a full, structured answer with your concrete actions and outcomes."}`,
    evidenceQuote: detection.excerpt,
  }));

  return {
    generatedAt: new Date().toISOString(),
    rubricType,
    overallScore: 1.0,
    summary: isGibberish
      ? `Every criterion scored 1/4 because your responses were non-language or keyboard-mash text. Retry the session with real spoken or written answers to receive meaningful coaching.`
      : `Every criterion scored 1/4 because your responses were empty or too brief to evaluate. Answer each prompt with concrete context, your personal actions, and the outcome.`,
    criteria,
    topImprovements: [
      isGibberish
        ? "Give coherent, real sentences answering the interviewer's actual question instead of random characters."
        : "Give a complete response (roughly 60 to 120 seconds) instead of an empty or one-word reply.",
      rubricType === "technical"
        ? "Clarify inputs, constraints, and edge cases first, then walk through your approach and time/space complexity."
        : "Structure your behavioral answers using STAR: brief Situation and Task, detailed personal Actions ('I'), and a concrete Result.",
      "Directly engage with the interviewer's follow-up questions using specific examples from your own work.",
    ],
    strongerRewrite: {
      questionPrompt: firstQuestion.slice(0, 240),
      originalExcerpt: detection.excerpt,
      improvedAnswer:
        "No rewrite can be built from this session because you did not share a real experience or technical example yet. Try answering again with: (1) [describe the specific project or situation], (2) [explain the exact action you personally took and any trade-off], and (3) [state the concrete outcome or what you learned].",
      whyStronger:
        "InterBuddy never invents fake experiences or metrics. Once you share a real example, this section will restructure your own details into a stronger answer.",
    },
    disclaimer: `This is a practice estimate based on public information, not how ${intake.company} actually scores.`,
    ...(hintsRevealedCount !== undefined
      ? { hintsUsedCount: hintsRevealedCount }
      : {}),
    ...(hiddenTestsTotal !== undefined && hiddenTestsTotal > 0
      ? { hiddenTestsPassed, hiddenTestsTotal }
      : {}),
  };
}
