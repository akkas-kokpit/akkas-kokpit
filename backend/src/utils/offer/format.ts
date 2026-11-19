/**
 * Teklif ve sözleşmelerde kullanılan yazım biçimleri.
 */

const ONES = ["", "BİR", "İKİ", "ÜÇ", "DÖRT", "BEŞ", "ALTI", "YEDİ", "SEKİZ", "DOKUZ"];
const TENS = ["", "ON", "YİRMİ", "OTUZ", "KIRK", "ELLİ", "ALTMIŞ", "YETMİŞ", "SEKSEN", "DOKSAN"];
const GROUPS = ["", "BİN", "MİLYON", "MİLYAR"];

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const tens = Math.floor((n % 100) / 10);
  const ones = n % 10;
  // "YÜZ", "İKİYÜZ" (bir yüz değil)
  const hundredText = hundreds === 0 ? "" : (hundreds === 1 ? "" : ONES[hundreds]) + "YÜZ";
  return hundredText + TENS[tens] + ONES[ones];
}

/**
 * Tutarın yazıyla hali, sözleşmelerdeki gibi bitişik ve büyük harf:
 * 5000 → "BEŞBİN", 1500 → "BİNBEŞYÜZ", 12750 → "ONİKİBİNYEDİYÜZELLİ"
 */
export function amountInWords(amount: number): string {
  if (!Number.isInteger(amount) || amount < 0) return "";
  if (amount === 0) return "SIFIR";

  let rest = amount;
  let group = 0;
  let text = "";

  while (rest > 0 && group < GROUPS.length) {
    const part = rest % 1000;
    if (part > 0) {
      // 1000 → "BİN" (bir bin değil)
      const partText = group === 1 && part === 1 ? "" : belowThousand(part);
      text = partText + GROUPS[group] + text;
    }
    rest = Math.floor(rest / 1000);
    group++;
  }

  return text;
}

/** 5000 → "5.000" */
export function formatAmount(amount: number): string {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(amount);
}

/** Veritabanındaki tarih → "18/11/2026" */
export function formatSlashDate(date: Date): string {
  const iso = date.toISOString().slice(0, 10);
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

/** Veritabanındaki tarih → "18.11.2026" */
export function formatDotDate(date: Date): string {
  return formatSlashDate(date).replaceAll("/", ".");
}
