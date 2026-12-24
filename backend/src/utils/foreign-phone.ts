/**
 * Yabancı (Türkiye dışı) WhatsApp numarası. Yalnız "+" ya da "00" ile ülke koduyla yazılırsa
 * tanınır ("+49 176 1234 5678", "0044 7911 123456"); +90 / 0090 Türkiye'dir, burada sayılmaz.
 * Uluslararası biçim (E.164) 8–15 rakamdır; artısız rakamlar olarak tutulur: 4917612345678.
 * Artısız yazılan numara her zaman Türkiye numarası sayılır (+90 kendiliğinden).
 */
export function foreignPhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^(\+|00)/.test(text)) return null;
  if (/[^\d\s()+\-.]/.test(text) || (text.match(/\+/g)?.length ?? 0) > 1) return null;
  let d = text.replace(/\D/g, "");
  if (text.startsWith("00")) d = d.slice(2);
  if (d.startsWith("90")) return null;
  return /^[1-9]\d{7,14}$/.test(d) ? d : null;
}

/** Kayıtlı numara yabancı mı (90 ile başlamayan 8–15 rakam) */
export const isForeignNumber = (n: string) => !n.startsWith("90") && /^[1-9]\d{7,14}$/.test(n);

/** Yabancı numaranın gösterimi: "+4917612345678" */
export const showForeign = (n: string) => `+${n}`;
