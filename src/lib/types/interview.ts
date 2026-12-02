import { z } from "zod";

// Disable Zod v4 Function() JIT compilation so client validation stays CSP-safe.
z.config({ jitless: true });

export const INTERVIEW_LEVELS = ["intern", "new_grad", "experienced"] as const;
export type InterviewLevel = (typeof INTERVIEW_LEVELS)[number];

export const INTERVIEW_ROUNDS = [
  "recruiter_screen",
  "behavioral",
  "technical",
  "case",
  "final",
] as const;
export type InterviewRound = (typeof INTERVIEW_ROUNDS)[number];

export const INTERVIEW_MODES = ["text", "voice", "coding"] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

export const LEVEL_LABELS: Record<InterviewLevel, string> = {
  intern: "Internship",
  new_grad: "New Grad / Entry-Level",
  experienced: "Experienced / Industry",
};

export const ROUND_LABELS: Record<InterviewRound, string> = {
  recruiter_screen: "Recruiter Screen",
  behavioral: "Behavioral",
  technical: "Technical",
  case: "Case Study",
  final: "Final / Onsite Loop",
};

export const MODE_LABELS: Record<InterviewMode, string> = {
  text: "Text Interview",
  voice: "Voice Mode",
  coding: "Live Coding Mode",
};

export const IntakeSchema = z.object({
  company: z.string().trim().min(1, "Company name is required").max(120),
  roleTitle: z.string().trim().min(1, "Role title is required").max(160),
  level: z.enum(INTERVIEW_LEVELS),
  round: z.enum(INTERVIEW_ROUNDS),
  interviewDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Please choose a valid interview date"),
  jobDescription: z.string().trim().max(15000).optional().default(""),
  resume: z.string().trim().max(15000).optional().default(""),
  focusAreas: z.string().trim().max(1000).optional().default(""),
  nervousAbout: z.string().trim().max(2000).optional().default(""),
});

export type InterviewIntake = z.infer<typeof IntakeSchema>;

export const SOURCE_TYPES = ["official source", "candidate reports"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const SOURCE_COVERAGE_LEVELS = [
  "strong",
  "limited",
  "conflicting",
  "none",
] as const;
export type SourceCoverage = (typeof SOURCE_COVERAGE_LEVELS)[number];

export const GroundedSourceSchema = z.object({
  id: z.number().int().nonnegative(),
  title: z.string(),
  url: z.string().url(),
  domain: z.string(),
  sourceType: z.enum(SOURCE_TYPES),
});

export type GroundedSource = z.infer<typeof GroundedSourceSchema>;

export const CitedClaimSchema = z.object({
  claim: z.string().min(1),
  sourceType: z.enum(SOURCE_TYPES),
  sourceIds: z.array(z.number().int().nonnegative()).min(1),
});

export type CitedClaim = z.infer<typeof CitedClaimSchema>;

export const PrepChecklistItemSchema = z.object({
  id: z.string().min(1),
  task: z.string().min(1),
  rationale: z.string().min(1),
  sourceIds: z.array(z.number().int().nonnegative()),
  tailoredFromIntake: z.boolean().optional(),
});

export type PrepChecklistItem = z.infer<typeof PrepChecklistItemSchema>;

export const ResearchBriefSchema = z.object({
  generatedAt: z.string(),
  sourceCoverage: z.enum(SOURCE_COVERAGE_LEVELS),
  coverageNote: z.string(),
  summary: z.string(),
  formatAndLength: z.array(CitedClaimSchema),
  commonQuestionTypes: z.array(CitedClaimSchema),
  whatInterviewersValue: z.array(CitedClaimSchema),
  commonMistakes: z.array(CitedClaimSchema),
  prepChecklist: z.array(PrepChecklistItemSchema),
  sources: z.array(GroundedSourceSchema),
  searchQueries: z.array(z.string()),
});

export type ResearchBrief = z.infer<typeof ResearchBriefSchema>;

// --- Phase 2: Mock Interview Plan, Transcript & Scoring ---

export const InterviewerPersonaSchema = z.object({
  name: z.string().min(1),
  roleTitle: z.string().min(1),
  tone: z.string().min(1),
  pacing: z.string().min(1),
  probingStyle: z.string().min(1),
  openingGreeting: z.string().min(1),
});

export type InterviewerPersona = z.infer<typeof InterviewerPersonaSchema>;

export const PlannedQuestionSchema = z.object({
  id: z.string().min(1),
  index: z.number().int().nonnegative(),
  prompt: z.string().min(1),
  category: z.string().min(1),
  intent: z.string().min(1),
  targetSeconds: z.number().int().min(30).max(600),
});

export type PlannedQuestion = z.infer<typeof PlannedQuestionSchema>;

export const MockInterviewPlanSchema = z.object({
  generatedAt: z.string(),
  persona: InterviewerPersonaSchema,
  questions: z.array(PlannedQuestionSchema).min(4).max(6),
});

export type MockInterviewPlan = z.infer<typeof MockInterviewPlanSchema>;

export const TranscriptEntrySchema = z.object({
  id: z.string().min(1),
  role: z.enum(["interviewer", "candidate"]),
  text: z.string().min(1),
  timestamp: z.string(),
  questionIndex: z.number().int().nonnegative(),
  isFollowUp: z.boolean().optional(),
  durationSeconds: z.number().int().nonnegative().optional(),
  inputMethod: z.enum(["text", "voice"]).optional(),
});

export type TranscriptEntry = z.infer<typeof TranscriptEntrySchema>;

export const RUBRIC_TYPES = ["behavioral", "technical"] as const;
export type RubricType = (typeof RUBRIC_TYPES)[number];

export const RubricCriterionScoreSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  score: z.number().int().min(1).max(4),
  rationale: z.string().min(1),
  evidenceQuote: z.string().min(1),
});

export type RubricCriterionScore = z.infer<typeof RubricCriterionScoreSchema>;

export const WeakAnswerRewriteSchema = z.object({
  questionPrompt: z.string().min(1),
  originalExcerpt: z.string().min(1),
  improvedAnswer: z.string().min(1),
  whyStronger: z.string().min(1),
});

export type WeakAnswerRewrite = z.infer<typeof WeakAnswerRewriteSchema>;

export const InterviewFeedbackSchema = z.object({
  generatedAt: z.string(),
  rubricType: z.enum(RUBRIC_TYPES),
  overallScore: z.number().min(1).max(4),
  summary: z.string().min(1),
  criteria: z.array(RubricCriterionScoreSchema).length(6),
  topImprovements: z.array(z.string().min(1)).min(1).max(3),
  strongerRewrite: WeakAnswerRewriteSchema,
  disclaimer: z.string().min(1),
  isSampleData: z.boolean().optional(),
  hintsUsedCount: z.number().int().nonnegative().optional(),
  hiddenTestsPassed: z.number().int().nonnegative().optional(),
  hiddenTestsTotal: z.number().int().nonnegative().optional(),
});

export type InterviewFeedback = z.infer<typeof InterviewFeedbackSchema>;

// --- Phase 4: Coding Mode Types (forward-compatible on Session Record) ---

export const CODING_HINT_TIERS = ["nudge", "approach", "near_solution"] as const;
export type CodingHintTier = (typeof CODING_HINT_TIERS)[number];

export const CodingTestCaseSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  args: z.array(z.unknown()),
  expected: z.unknown(),
});

export type CodingTestCase = z.infer<typeof CodingTestCaseSchema>;

/**
 * Client-safe coding problem shape.
 * Hidden test cases, unrevealed hints, and the reference solution are NEVER sent
 * to the client when the problem is loaded; they stay sealed on the server behind
 * `problemToken` until hint reveal or final Submit & Score.
 */
export const CodingProblemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  difficulty: z.enum(["easy", "medium", "hard"]),
  statement: z.string().min(1),
  constraints: z.array(z.string().min(1)),
  examples: z.array(
    z.object({
      input: z.string(),
      output: z.string(),
      explanation: z.string().optional(),
    })
  ),
  functionName: z.string().min(1),
  starterCode: z.string().min(1),
  visibleTests: z.array(CodingTestCaseSchema).min(2),
  hiddenTestCount: z.number().int().min(3),
  problemToken: z.string().min(1),
  expectedComplexity: z.string().optional(),
  // Optional backwards-compat fields (never populated by /api/coding/problem)
  hiddenTests: z.array(CodingTestCaseSchema).optional(),
  progressiveHints: z.array(z.string().min(1)).optional(),
});

export type CodingProblem = z.infer<typeof CodingProblemSchema>;

export interface CodingTestResult {
  testId: string;
  description: string;
  passed: boolean;
  actual?: string;
  expected?: string;
  error?: string;
  hidden?: boolean;
}

export interface CodingHintRecord {
  level: 1 | 2 | 3;
  tier: CodingHintTier;
  text: string;
  revealedAt: string;
}

export interface CodingSessionState {
  problem: CodingProblem;
  code: string;
  hintsRevealed: CodingHintRecord[];
  lastVisibleResults?: CodingTestResult[];
  lastHiddenResults?: CodingTestResult[];
  lastStdout?: string;
  lastError?: string;
}

export interface InterviewSessionRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  intake: InterviewIntake;
  brief?: ResearchBrief;
  researchSkipped?: boolean;
  researchSkippedReason?: string;
  checkedChecklistIds: string[];
  plan?: MockInterviewPlan;
  selectedMode?: InterviewMode;
  transcript?: TranscriptEntry[];
  codingState?: CodingSessionState;
  feedback?: InterviewFeedback;
}

export interface ApiErrorPayload {
  code:
    | "MISSING_API_KEY"
    | "SEARCH_QUOTA_EXCEEDED"
    | "RATE_LIMITED"
    | "DEMO_RATE_LIMIT"
    | "PYTHON_RUNTIME_UNAVAILABLE"
    | "VALIDATION_ERROR"
    | "UPSTREAM_ERROR"
    | "PARSE_ERROR"
    | "NAVIGATION_TIMEOUT"
    | "UNKNOWN_ERROR";
  message: string;
  retryAfterSeconds?: number;
  details?: string;
}
