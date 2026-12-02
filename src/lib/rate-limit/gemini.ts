import { NextResponse } from "next/server";
import type { ApiErrorPayload } from "@/lib/types/interview";

const WINDOW_MS = 60 * 60 * 1000; // 1 hour sliding window
const DEFAULT_MAX_REQUESTS_PER_HOUR = 40;
const MAX_TRACKED_IPS = 2000;

interface RateLimitStore {
  hitsByIp: Map<string, number[]>;
}

const globalForRateLimit = globalThis as unknown as {
  __interbuddyGeminiRateLimit?: RateLimitStore;
};

function getStore(): RateLimitStore {
  if (!globalForRateLimit.__interbuddyGeminiRateLimit) {
    globalForRateLimit.__interbuddyGeminiRateLimit = {
      hitsByIp: new Map<string, number[]>(),
    };
  }
  return globalForRateLimit.__interbuddyGeminiRateLimit;
}

function getMaxRequestsPerHour(): number {
  const raw = process.env.GEMINI_RATE_LIMIT_PER_HOUR?.trim();
  if (!raw) return DEFAULT_MAX_REQUESTS_PER_HOUR;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_MAX_REQUESTS_PER_HOUR;
  }
  return parsed;
}

/**
 * Extracts the client IP address from standard proxy / Cloud Run / App Hosting headers.
 */
export function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor
      .split(",")
      .map((part) => part.trim())
      .find(Boolean);
    if (first) return first;
  }

  const realIp =
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

function pruneStaleIps(store: RateLimitStore, now: number): void {
  if (store.hitsByIp.size < MAX_TRACKED_IPS) return;
  for (const [ip, timestamps] of store.hitsByIp.entries()) {
    const recent = timestamps.filter((ts) => now - ts < WINDOW_MS);
    if (recent.length === 0) {
      store.hitsByIp.delete(ip);
    } else {
      store.hitsByIp.set(ip, recent);
    }
  }
}

/**
 * Enforces an in-memory per-IP sliding-window rate limit (default: 40 Gemini calls/IP/hour)
 * designed for single-instance Firebase App Hosting (`maxInstances: 1`).
 *
 * Returns a 429 NextResponse when the IP has exceeded the limit, or `null` when allowed.
 */
export function enforceGeminiRateLimit(request: Request): NextResponse | null {
  const maxRequests = getMaxRequestsPerHour();
  const now = Date.now();
  const ip = getClientIp(request);
  const store = getStore();

  pruneStaleIps(store, now);

  const existing = store.hitsByIp.get(ip) ?? [];
  const recent = existing.filter((ts) => now - ts < WINDOW_MS);

  if (recent.length >= maxRequests) {
    store.hitsByIp.set(ip, recent);
    const oldestInWindow = recent[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldestInWindow + WINDOW_MS - now) / 1000)
    );

    const payload: ApiErrorPayload = {
      code: "DEMO_RATE_LIMIT",
      message: "Demo limit reached, try again later.",
      retryAfterSeconds,
    };

    return NextResponse.json(payload, {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
        "X-RateLimit-Limit": String(maxRequests),
        "X-RateLimit-Remaining": "0",
      },
    });
  }

  recent.push(now);
  store.hitsByIp.set(ip, recent);
  return null;
}
