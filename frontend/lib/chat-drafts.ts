import { useSyncExternalStore } from "react";

/**
 * KİS'te yarım kalan mesajlar. Yazılıp gönderilmeyen metin bu tarayıcıda, kişiye
 * özel saklanır; sohbete dönünce yazı alanında bulunur. Sunucuya gitmez.
 */
type Drafts = Readonly<Record<string, string>>;

const EMPTY: Drafts = {};
const cache = new Map<number, Drafts>();
const listeners = new Set<() => void>();

const storageKey = (userId: number) => `kokpit-kis-taslak-${userId}`;

function draftsOf(userId: number): Drafts {
  const cached = cache.get(userId);
  if (cached) return cached;
  let drafts: Drafts = EMPTY;
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey(userId)) ?? "{}");
    if (stored && typeof stored === "object") {
      drafts = Object.fromEntries(
        Object.entries(stored).filter((item): item is [string, string] => typeof item[1] === "string"),
      );
    }
  } catch {
    // Tarayıcı saklamaya izin vermiyorsa taslak yalnız sayfa açıkken durur
  }
  cache.set(userId, drafts);
  return drafts;
}

export function readChatDraft(userId: number, conversationId: number): string {
  return draftsOf(userId)[conversationId] ?? "";
}

export function saveChatDraft(userId: number, conversationId: number, text: string): void {
  const current = draftsOf(userId);
  const value = text.trim() ? text : "";
  if ((current[conversationId] ?? "") === value) return;
  const next: Record<string, string> = { ...current };
  if (value) next[conversationId] = value;
  else delete next[conversationId];
  cache.set(userId, next);
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(next));
  } catch {
    // Yer yoksa ya da izin yoksa sayfa açık kaldıkça bellekte durur
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Sohbet listesindeki "Taslak: …" satırları */
export function useChatDrafts(userId: number): Drafts {
  return useSyncExternalStore(
    subscribe,
    () => draftsOf(userId),
    () => EMPTY,
  );
}
