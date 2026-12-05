/**
 * Firma unvanlarını listelerde kısa göstermek için yardımcı.
 *
 * Yalnızca görünüm içindir: kayıttaki unvan değişmez, teklif ve sözleşme
 * belgelerinde tam unvan kullanılmaya devam eder.
 *
 * Örnek:
 *   "AKİPEK POLYESTER ELYAF VE GIDA SANAYİ VE TİCARET ANONİM ŞİRKETİ"
 *   → "AKİPEK POLYESTER ELYAF VE GIDA SAN. VE TİC. A.Ş."
 */

/** Türkçe harflerin büyük/küçük ve noktasız yazılışlarını birlikte yakalar */
const LETTER_VARIANTS: Record<string, string> = {
  I: "IıİiÍí",
  İ: "İiIı",
  Ş: "ŞşSs",
  Ç: "ÇçCc",
  Ğ: "ĞğGg",
  Ö: "ÖöOo",
  Ü: "ÜüUu",
};

function letter(char: string): string {
  const upper = char.toLocaleUpperCase("tr-TR");
  const variants = LETTER_VARIANTS[upper];
  if (variants) return `[${variants}]`;
  if (/\p{L}/u.test(char)) return `[${upper}${char.toLocaleLowerCase("tr-TR")}]`;
  return char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** "SANAYİ VE TİCARET" gibi bir kalıbı harf ve boşluk farklarına dayanıklı ifadeye çevirir */
function pattern(text: string): string {
  return text
    .split(" ")
    .map((word) => [...word].map(letter).join(""))
    .join("\\s+");
}

/** Kelime sınırı: Türkçe harflerde \b çalışmadığı için harf kontrolüyle. Tireli adlar ("ENERJİ TİCARET-…") kısaltılmaz. */
const START = "(?<![\\p{L}-])";
const END = "(?![\\p{L}-])";

/** Sıra önemli: uzun kalıplar önce */
const RULES: [RegExp, string][] = [
  [`${pattern("ANONİM ŞİRKETİ")}`, "A.Ş."],
  [`${pattern("A")}\\.\\s?${pattern("Ş")}\\.?`, "A.Ş."],
  [`${pattern("LİMİTED ŞİRKETİ")}`, "LTD. ŞTİ."],
  [`${pattern("LTD")}\\.?\\s*${pattern("ŞTİ")}\\.?`, "LTD. ŞTİ."],
  [`${pattern("SANAYİ")}`, "SAN."],
  [`${pattern("TİCARET")}`, "TİC."],
  [`${pattern("İTHALAT")}`, "İTH."],
  [`${pattern("İHRACAT")}`, "İHR."],
  [`${pattern("İNŞAAT")}`, "İNŞ."],
  [`${pattern("MÜHENDİSLİK")}`, "MÜH."],
  [`${pattern("PAZARLAMA")}`, "PAZ."],
].map(([source, short]) => [new RegExp(`${START}${source}${END}`, "gu"), short]);

/** Unvanı listede gösterilecek kısa haline getirir */
export function shortCompanyTitle(name: string): string {
  let result = name.replace(/\s+/g, " ").trim();
  for (const [regex, short] of RULES) result = result.replace(regex, short);
  // Kısaltmadan sonra kalan çift noktaları ve boşlukları temizle
  return result
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Adreste art arda tekrar eden kelimeyi tek bırakır (yalnızca görünüm):
 * "… NO: 12/1 EYYÜBİYE EYYÜBİYE / ŞANLIURFA" → "… NO: 12/1 EYYÜBİYE / ŞANLIURFA".
 * Açık adreste ilçe zaten yazılıyken sonuna "ilçe / il" eklenen kayıtlar için.
 */
export function tidyAddress(address: string): string {
  return address
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?<!\p{L})(\p{L}{3,})(?:\s+\1)+(?!\p{L})/giu, (match, word: string) => {
      const words = match.split(" ");
      const same = words.every((item) => item.toLocaleUpperCase("tr-TR") === word.toLocaleUpperCase("tr-TR"));
      return same ? word : match;
    });
}
