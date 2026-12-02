import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    console.log(
      "[HYDRATION-DEBUG-REPORT]",
      JSON.stringify({
        receivedAt: new Date().toISOString(),
        host: request.headers.get("host"),
        origin: request.headers.get("origin"),
        referer: request.headers.get("referer"),
        secFetchSite: request.headers.get("sec-fetch-site"),
        secFetchMode: request.headers.get("sec-fetch-mode"),
        report: body,
      })
    );
    return NextResponse.json({ ok: true }, { status: 200 });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
