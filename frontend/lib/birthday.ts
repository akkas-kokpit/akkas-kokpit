import { apiFetch } from "@/lib/api";

/**
 * Doğum günü kutlaması. Tarih kişi kartından (İK) gelir; sunucu yalnızca
 * "bugün mü" bilgisini verir, doğum tarihi ekrana hiç gelmez.
 */
export async function fetchMyBirthday(): Promise<boolean> {
  return (await apiFetch<{ today: boolean }>("/auth/me/birthday")).today === true;
}

/** Kutlamayı herhangi bir günde görmek için: yalnızca açan kişinin ekranında çıkar */
export const BIRTHDAY_PREVIEW_HREF = "/anasayfa?kutlama=dogum-gunu";

export function isBirthdayPreview(): boolean {
  return new URLSearchParams(window.location.search).get("kutlama") === "dogum-gunu";
}

// ── Hediye kutusu yılda bir kez kendiliğinden çıkar (bu tarayıcıda) ──

const giftKey = (userId: number, day: string) => `kokpit-dogum-gunu:${userId}:${day.slice(0, 4)}`;

export function isGiftSeen(userId: number, day: string): boolean {
  try {
    return localStorage.getItem(giftKey(userId, day)) === "true";
  } catch {
    return false;
  }
}

export function markGiftSeen(userId: number, day: string) {
  try {
    localStorage.setItem(giftKey(userId, day), "true");
  } catch {
    // Tarayıcı izin vermezse kutu sonraki girişte yine çıkar
  }
}
