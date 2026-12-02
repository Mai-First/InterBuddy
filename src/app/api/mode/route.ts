import { NextResponse } from "next/server";
import { isSampleModeEnabled } from "@/lib/sample/mode";

export async function GET() {
  return NextResponse.json(
    { sampleMode: isSampleModeEnabled() },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
