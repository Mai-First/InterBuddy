import type {
  InterviewIntake,
  InterviewSessionRecord,
  ResearchBrief,
} from "@/lib/types/interview";

const STORAGE_KEY = "interbuddy:sessions:v1";
const EMPTY_SESSIONS: InterviewSessionRecord[] = [];

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined = undefined;
let cachedSessions: InterviewSessionRecord[] = EMPTY_SESSIONS;
let memoryFallbackSessions: InterviewSessionRecord[] = EMPTY_SESSIONS;

function getSafeLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    const storage = window.localStorage;
    if (!storage) return null;
    // Probe access safely so cross-site/sandboxed iframes never throw during hydration.
    storage.getItem(STORAGE_KEY);
    return storage;
  } catch {
    return null;
  }
}

function notifyListeners(): void {
  cachedRaw = undefined;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeSessions(callback: () => void): () => void {
  listeners.add(callback);
  if (typeof window !== "undefined") {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        cachedRaw = undefined;
        callback();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(callback);
      window.removeEventListener("storage", onStorage);
    };
  }
  return () => {
    listeners.delete(callback);
  };
}

export function getServerSessionsSnapshot(): InterviewSessionRecord[] {
  return EMPTY_SESSIONS;
}

function generateSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function listSessions(): InterviewSessionRecord[] {
  if (typeof window === "undefined") return EMPTY_SESSIONS;
  const storage = getSafeLocalStorage();
  if (!storage) {
    return memoryFallbackSessions;
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedSessions;
    }
    cachedRaw = raw;
    if (!raw) {
      cachedSessions = EMPTY_SESSIONS;
      return cachedSessions;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedSessions = EMPTY_SESSIONS;
      return cachedSessions;
    }
    cachedSessions = (parsed as InterviewSessionRecord[]).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
    return cachedSessions;
  } catch {
    cachedSessions = EMPTY_SESSIONS;
    return cachedSessions;
  }
}

function saveAllSessions(sessions: InterviewSessionRecord[]): void {
  if (typeof window === "undefined") return;
  const sorted = [...sessions].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
  memoryFallbackSessions = sorted;
  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(sorted));
    } catch {
      // Storage quota exceeded or restricted; memoryFallbackSessions still preserves session.
    }
  }
  notifyListeners();
}

export function getSession(id: string): InterviewSessionRecord | null {
  const sessions = listSessions();
  return sessions.find((s) => s.id === id) ?? null;
}

export function createSession(
  intake: InterviewIntake,
  brief?: ResearchBrief,
  options?: { researchSkipped?: boolean; researchSkippedReason?: string }
): InterviewSessionRecord {
  const now = new Date().toISOString();
  const record: InterviewSessionRecord = {
    id: generateSessionId(),
    createdAt: now,
    updatedAt: now,
    intake,
    brief,
    ...(options?.researchSkipped
      ? {
          researchSkipped: true,
          researchSkippedReason: options.researchSkippedReason,
        }
      : {}),
    checkedChecklistIds: [],
  };
  const existing = listSessions();
  saveAllSessions([record, ...existing]);
  return record;
}

export function updateSession(
  id: string,
  updater: (session: InterviewSessionRecord) => InterviewSessionRecord
): InterviewSessionRecord | null {
  const sessions = listSessions();
  const index = sessions.findIndex((s) => s.id === id);
  if (index === -1) return null;

  const updated: InterviewSessionRecord = {
    ...updater(sessions[index]),
    updatedAt: new Date().toISOString(),
  };
  const next = [...sessions];
  next[index] = updated;
  saveAllSessions(next);
  return updated;
}

export function toggleChecklistItem(
  sessionId: string,
  itemId: string
): InterviewSessionRecord | null {
  return updateSession(sessionId, (session) => {
    const exists = session.checkedChecklistIds.includes(itemId);
    const checkedChecklistIds = exists
      ? session.checkedChecklistIds.filter((id) => id !== itemId)
      : [...session.checkedChecklistIds, itemId];
    return { ...session, checkedChecklistIds };
  });
}

export function deleteSession(sessionId: string): void {
  const remaining = listSessions().filter((s) => s.id !== sessionId);
  saveAllSessions(remaining);
}

export function clearAllSessions(): void {
  saveAllSessions([]);
}

export function exportSessionsJson(): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      sessions: listSessions(),
    },
    null,
    2
  );
}
