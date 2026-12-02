import crypto from "node:crypto";
import type { CodingTestCase } from "@/lib/types/interview";

/**
 * Server-only vault for Coding Mode secrets (hidden tests, unrevealed hints,
 * and reference solution).
 *
 * Keeps secrets strictly on the server:
 * - Primary lookup uses an in-memory Map keyed by `problemId`.
 * - Backup recovery uses AES-256-GCM encryption into an opaque `problemToken`
 *   keyed by a server-only secret so dev hot-reloads never lose hidden tests
 *   while keeping plaintext completely unreadable to the browser client.
 * - `referenceSolution` is NEVER returned to the client by any route.
 */

export interface SealedCodingSecrets {
  problemId: string;
  functionName: string;
  hiddenTests: CodingTestCase[];
  hints: {
    nudge: string;
    approach: string;
    nearSolution: string;
  };
  referenceSolution: string;
  expectedComplexity?: string;
}

const memoryVault = new Map<string, SealedCodingSecrets>();
const MAX_VAULT_ENTRIES = 200;

function getServerVaultKey(): Buffer {
  // Derive a 32-byte AES-256 key strictly on the server from process env.
  const seed =
    process.env.GEMINI_API_KEY?.trim() ||
    "interbuddy-local-sample-mode-vault-key-v1";
  return crypto
    .createHash("sha256")
    .update(`interbuddy-coding-vault-v1:${seed}`)
    .digest();
}

export function sealCodingProblemSecrets(secrets: SealedCodingSecrets): string {
  // Evict oldest entries if map grows large
  if (memoryVault.size >= MAX_VAULT_ENTRIES) {
    const firstKey = memoryVault.keys().next().value;
    if (firstKey) memoryVault.delete(firstKey);
  }
  memoryVault.set(secrets.problemId, secrets);

  // Also encode an authenticated AES-256-GCM token (omitting referenceSolution
  // from the token payload since referenceSolution is only needed during initial verification).
  const tokenPayload = JSON.stringify({
    problemId: secrets.problemId,
    functionName: secrets.functionName,
    hiddenTests: secrets.hiddenTests,
    hints: secrets.hints,
    expectedComplexity: secrets.expectedComplexity,
  });

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getServerVaultKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(tokenPayload, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString("base64url")}.${authTag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function unsealCodingProblemSecrets(
  problemId: string,
  problemToken?: string
): Omit<SealedCodingSecrets, "referenceSolution"> | null {
  const fromMemory = memoryVault.get(problemId);
  if (fromMemory) {
    return {
      problemId: fromMemory.problemId,
      functionName: fromMemory.functionName,
      hiddenTests: fromMemory.hiddenTests,
      hints: fromMemory.hints,
      expectedComplexity: fromMemory.expectedComplexity,
    };
  }

  if (!problemToken) return null;

  try {
    const parts = problemToken.split(".");
    if (parts.length !== 3) return null;
    const iv = Buffer.from(parts[0], "base64url");
    const authTag = Buffer.from(parts[1], "base64url");
    const encrypted = Buffer.from(parts[2], "base64url");

    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      getServerVaultKey(),
      iv
    );
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString("utf8");

    const parsed = JSON.parse(decrypted) as Omit<
      SealedCodingSecrets,
      "referenceSolution"
    >;
    if (parsed.problemId !== problemId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
