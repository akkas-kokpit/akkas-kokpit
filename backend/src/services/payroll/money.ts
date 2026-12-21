/**
 * Bordro için sabit noktalı para aritmetiği. Kayan nokta (number) kullanılmaz:
 * 0,1 + 0,2 gibi hatalar bordroda kuruş farkı çıkarır.
 *
 * Değerler 10^-8 TL biriminde bigint olarak tutulur. Ara sonuçlar
 * yuvarlanmadan taşınır, yalnızca bordroya yazılan kalemler kuruşa
 * yuvarlanır (DİA ile aynı davranış).
 */

export type Money = bigint;

const DECIMALS = 8;
export const SCALE = 10n ** BigInt(DECIMALS);
const KURUS = 10n ** BigInt(DECIMALS - 2);

/** "42840.00", "0.00759", 42840 → Money */
export function money(value: string | number | bigint): Money {
  if (typeof value === "bigint") return value * SCALE;
  const text = typeof value === "number" ? String(value) : value.trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new Error(`Geçersiz tutar: ${value}`);
  const [, sign, whole, frac = ""] = match;
  if (frac.length > DECIMALS) throw new Error(`En fazla ${DECIMALS} ondalık hane: ${value}`);
  const amount = BigInt(whole) * SCALE + BigInt(frac.padEnd(DECIMALS, "0"));
  return sign ? -amount : amount;
}

export const ZERO: Money = 0n;

/** a × b (ikisi de Money ölçeğinde); sonuç aşağı kırpılır */
export function mul(a: Money, b: Money): Money {
  return (a * b) / SCALE;
}

/** a × n / d (tam sayılarla oranlama, örn. gün/30) */
export function ratio(a: Money, n: number | bigint, d: number | bigint): Money {
  return (a * BigInt(n)) / BigInt(d);
}

export function min(a: Money, b: Money): Money {
  return a < b ? a : b;
}

export function max(a: Money, b: Money): Money {
  return a > b ? a : b;
}

/** Kuruşa yuvarla, yarım kuruş yukarı (1.250,775 → 1.250,78) */
export function round2(a: Money): Money {
  const sign = a < 0n ? -1n : 1n;
  const abs = a < 0n ? -a : a;
  const rounded = ((abs + KURUS / 2n) / KURUS) * KURUS;
  return sign * rounded;
}

/** Tam liraya aşağı yuvarla (BES katkı payı) */
export function floorLira(a: Money): Money {
  if (a <= 0n) return 0n;
  return (a / SCALE) * SCALE;
}

/** "33803.77" — iki ondalık, yuvarlayarak */
export function toFixed2(a: Money): string {
  const r = round2(a);
  const sign = r < 0n ? "-" : "";
  const abs = r < 0n ? -r : r;
  const kurus = abs / KURUS;
  const lira = kurus / 100n;
  const rest = (kurus % 100n).toString().padStart(2, "0");
  return `${sign}${lira}.${rest}`;
}

/** "33.803,77" — ekranda gösterim için */
export function formatTL(a: Money): string {
  const [whole, frac] = toFixed2(a).split(".");
  const negative = whole.startsWith("-");
  const digits = negative ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negative ? "-" : ""}${grouped},${frac}`;
}
