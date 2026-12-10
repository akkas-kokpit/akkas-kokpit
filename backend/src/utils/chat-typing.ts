/**
 * "Yazıyor…" bilgisi: kısa ömürlü olduğu için veritabanına yazılmaz, sunucu
 * belleğinde tutulur. Yazan kişi birkaç saniyede bir bildirir; son bildirimden
 * TYPING_TTL_MS sonra düşer. (Birden fazla backend çalışırsa yalnızca aynı
 * sunucuya düşen istekler birbirini görür; bu durumda gösterge bazen gecikir.)
 */
const TYPING_TTL_MS = 6_000;

const typing = new Map<number, Map<number, { name: string; at: number }>>();

export function markTyping(conversationId: number, userId: number, name: string): void {
  let users = typing.get(conversationId);
  if (!users) {
    users = new Map();
    typing.set(conversationId, users);
  }
  users.set(userId, { name, at: Date.now() });
}

export function stopTyping(conversationId: number, userId: number): void {
  typing.get(conversationId)?.delete(userId);
}

/** Şu an yazanların adları (bakan kişi hariç) */
export function typingNames(conversationId: number, viewerId: number): string[] {
  const users = typing.get(conversationId);
  if (!users) return [];
  const now = Date.now();
  const names: string[] = [];
  for (const [userId, entry] of users) {
    if (now - entry.at > TYPING_TTL_MS) {
      users.delete(userId);
      continue;
    }
    if (userId !== viewerId) names.push(entry.name);
  }
  if (users.size === 0) typing.delete(conversationId);
  return names;
}
