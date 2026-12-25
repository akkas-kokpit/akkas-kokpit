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

// ── Bugün doğum günü olan çalışanlar (özellik kapalıysa liste boş gelir) ──

export type BirthdayPerson = { id: number; fullName: string; wished: boolean };

export const BIRTHDAY_MESSAGE_MAX_LENGTH = 300;

export async function fetchTodayBirthdays(): Promise<BirthdayPerson[]> {
  return (await apiFetch<{ people: BirthdayPerson[] }>("/birthdays/today")).people;
}

/** Kutlama mesajı KİS'te birebir sohbete düşer */
export async function sendBirthdayWish(userId: number, message: string): Promise<void> {
  await apiFetch<null>(`/birthdays/${userId}/wish`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
}

/** Hazır gelen mesaj; gönderen değiştirebilir */
export function birthdayMessage(fullName: string): string {
  return `Sayın ${fullName},\n\nDoğum gününüzü en içten dileklerimle kutlar, yeni yaşınızın size sağlık, huzur ve başarı getirmesini dilerim. 🎂`;
}

// ── Çarpıya basan kişi satırı o gün bir daha görmez (bu tarayıcıda) ──

const stripKey = (userId: number) => `kokpit-dogum-gunu-satiri:${userId}`;

export function isBirthdayStripClosed(userId: number, day: string): boolean {
  try {
    return localStorage.getItem(stripKey(userId)) === day;
  } catch {
    return false;
  }
}

export function closeBirthdayStrip(userId: number, day: string) {
  try {
    localStorage.setItem(stripKey(userId), day);
  } catch {
    // Tarayıcı izin vermezse satır sonraki girişte yine çıkar
  }
}
