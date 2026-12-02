import { NextResponse } from "next/server";
import { z } from "zod";
import { unsealCodingProblemSecrets } from "@/lib/coding/vault";
import type { ApiErrorPayload } from "@/lib/types/interview";

const HiddenTestsRequestSchema = z.object({
  problemId: z.string().min(1),
  problemToken: z.string().min(1),
});

/**
 * Unseals hidden tests ONLY when the user commits to Submit & Score.
 * Never returns the referenceSolution (which remains strictly server-side).
 */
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

  const parsed = HiddenTestsRequestSchema.safeParse(body);
  if (!parsed.success) {
    const payload: ApiErrorPayload = {
      code: "VALIDATION_ERROR",
      message: "Invalid hidden tests submission request.",
    };
    return NextResponse.json(payload, { status: 400 });
  }

  const secrets = unsealCodingProblemSecrets(
    parsed.data.problemId,
    parsed.data.problemToken
  );

  if (!secrets) {
    const payload: ApiErrorPayload = {
      code: "VALIDATION_ERROR",
      message:
        "Could not unseal hidden tests for this coding problem. Please regenerate the problem and try again.",
    };
    return NextResponse.json(payload, { status: 404 });
  }

  return NextResponse.json(
    {
      hiddenTests: secrets.hiddenTests,
      expectedComplexity: secrets.expectedComplexity,
    },
    { status: 200 }
  );
}
