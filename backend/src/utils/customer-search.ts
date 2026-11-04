/**
 * Firma aramasında kullanılan metin sadeleştirme.
 * "BAYRAMPAŞA", "Bayrampaşa" ve "bayrampasa" aynı sonuca çıkar.
 * Hem aktarımda (searchText alanı) hem aramada aynı fonksiyon kullanılır.
 */
const FOLD: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
  â: "a",
  î: "i",
  û: "u",
};

export function normalizeSearch(value: string): string {
  return value
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşüâîû]/g, (ch) => FOLD[ch] ?? ch)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function buildCustomerSearchText(parts: Array<string | null | undefined>) {
  return normalizeSearch(parts.filter(Boolean).join(" "));
}
