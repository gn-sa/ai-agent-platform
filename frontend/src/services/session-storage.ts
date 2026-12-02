import type { StoredChatSession } from "@/types/chat";

const STORAGE_KEY_PREFIX = "ai_chat_session:";

function getStorageKey(tenantSlug: string): string {
  return `${STORAGE_KEY_PREFIX}${tenantSlug}`;
}

function getBrowserSessionStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function loadChatSession(tenantSlug: string): StoredChatSession | null {
  const storage = getBrowserSessionStorage();
  if (!storage) {
    return null;
  }

  const key = getStorageKey(tenantSlug);

  try {
    const raw = storage.getItem(key);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as Partial<StoredChatSession>;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      parsed.tenantSlug !== tenantSlug ||
      typeof parsed.conversationId !== "string" ||
      parsed.conversationId.trim().length === 0 ||
      typeof parsed.sessionToken !== "string" ||
      parsed.sessionToken.trim().length === 0
    ) {
      storage.removeItem(key);
      return null;
    }

    return {
      tenantSlug: parsed.tenantSlug,
      conversationId: parsed.conversationId,
      sessionToken: parsed.sessionToken
    };
  } catch {
    storage.removeItem(key);
    return null;
  }
}

export function saveChatSession(session: StoredChatSession): void {
  const storage = getBrowserSessionStorage();
  if (!storage) {
    return;
  }

  try {
    storage.setItem(getStorageKey(session.tenantSlug), JSON.stringify(session));
  } catch {
    // Ignore storage quota or private mode failures gracefully.
  }
}

export function clearChatSession(tenantSlug: string): void {
  const storage = getBrowserSessionStorage();
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(getStorageKey(tenantSlug));
  } catch {
    // Ignore storage access errors gracefully.
  }
}
