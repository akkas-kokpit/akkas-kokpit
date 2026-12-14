/**
 * Telefon alanı: bir ya da birden fazla numara ("/" veya "," ile ayrılmış).
 * Türkiye numaraları: alan koduyla 10 hane (başında 0 veya +90 olabilir),
 * ilk hane 2/3/4 (sabit), 5 (cep) ya da 8 (kurumsal) olmalı.
 * "+" ile başlayıp +90 olmayan numaralar yabancı numara kabul edilir (8–15 hane).
 */
export function isValidPhoneNumber(raw: string): boolean {
  const value = raw.trim();
  if (!value) return false;

  const digits = value.replace(/\D/g, "");

  if (value.startsWith("+") && !digits.startsWith("90")) {
    return digits.length >= 8 && digits.length <= 15;
  }

  let national = digits;
  if (national.length === 12 && national.startsWith("90")) {
    national = national.slice(2);
  } else if (national.length === 11 && national.startsWith("0")) {
    national = national.slice(1);
  }

  return national.length === 10 && /^[23458]/.test(national);
}

export function isValidPhoneList(value: string): boolean {
  const parts = value
    .split(/[\/,]/)
    .map((part) => part.trim())
    .filter(Boolean);

  return parts.length > 0 && parts.every(isValidPhoneNumber);
}

/**
 * Gösterim biçimi (ekranla aynı): "05551234567", "+90 555 123 4567"
 * → "0 555 123 45 67". "/" ya da "," ile ayrılmış birden fazla numara tek tek
 * biçimlenir; tanınmayan (yabancı, dahili vb.) numaralar olduğu gibi kalır.
 */
export function formatPhoneDisplay(raw: string | null | undefined): string {
  if (!raw) return "";
  const value = raw.trim();
  if (!value) return "";
  if (/[\/,]/.test(value)) {
    return value
      .split(/\s*([\/,])\s*/)
      .map((part) => (part === "/" ? " / " : part === "," ? ", " : formatPhoneDisplay(part)))
      .join("");
  }
  let d = value.replace(/\D/g, "");
  if (value.startsWith("00")) d = d.slice(2);
  if ((value.startsWith("+") || value.startsWith("00")) && !d.startsWith("90")) return value;
  if (d.length === 12 && d.startsWith("90")) d = d.slice(2);
  if (d.length === 10 && !d.startsWith("0")) d = `0${d}`;
  if (!/^0\d{10}$/.test(d)) return value;
  return `${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
}
