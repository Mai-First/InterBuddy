import { NextResponse } from "next/server";
import { z } from "zod";
import { unsealCodingProblemSecrets } from "@/lib/coding/vault";
import { stripEmDashes } from "@/lib/text/sanitize";
import type { ApiErrorPayload, CodingHintTier } from "@/lib/types/interview";

const HintRequestSchema = z.object({
  problemId: z.string().min(1),
  problemToken: z.string().min(1),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});

const TIER_BY_LEVEL: Record<1 | 2 | 3, CodingHintTier> = {
  1: "nudge",
  2: "approach",
  3: "near_solution",
};

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    const payload: ApiErrorPayload = {
      code: "VALIDATION_ERROR",
      message: "Invalid JSON request body.",
    };
    return NextResponse.json(payload, { status: 400 });
  }

  const parsed = HintRequestSchema.safeParse(body);
  if (!parsed.success) {
    const payload: ApiErrorPayload = {
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message || "Invalid hint request.",
    };
    return NextResponse.json(payload, { status: 400 });
  }

  const { problemId, problemToken, level } = parsed.data;
  const secrets = unsealCodingProblemSecrets(problemId, problemToken);

  if (!secrets) {
    const payload: ApiErrorPayload = {
      code: "VALIDATION_ERROR",
      message:
        "Could not verify this coding problem's hint vault. Regenerate the problem to refresh hints.",
    };
    return NextResponse.json(payload, { status: 404 });
  }

  const tier = TIER_BY_LEVEL[level];
  const rawHint =
    level === 1
      ? secrets.hints.nudge
      : level === 2
        ? secrets.hints.approach
        : secrets.hints.nearSolution;

  return NextResponse.json(
    {
      hint: {
        level,
        tier,
        text: stripEmDashes(rawHint.trim()),
        revealedAt: new Date().toISOString(),
      },
    },
    { status: 200 }
  );
}
