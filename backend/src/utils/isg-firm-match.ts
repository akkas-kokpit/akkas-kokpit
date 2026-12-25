import { normalizeSearch } from "./customer-search.js";

/**
 * Uzmanın elle yazdığı firma adı ile Kokpit'teki unvan aynı firma olabilir mi?
 * Şirket türü ve faaliyet ekleri (SAN., TİC., LTD., ŞTİ., A.Ş. …) atılır,
 * kalan kelimelere bakılır:
 *   "AYDIN PLASTİK"  ~ "AYDINLAR PLASTİK AMBALAJ SAN. LTD. ŞTİ."   → benzer
 *   "EKO PACK"       ~ "EKOPACK AMBALAJ A.Ş."                      → benzer
 *   "AYDIN PLASTİK"  ~ "AYDIN MOBİLYA SAN. TİC. LTD."              → benzer değil
 *   "TEST FİRMA 1"   ~ "TEST FİRMA 12 LTD. ŞTİ."                   → benzer değil
 */

/** Anlam taşımayan ekler (normalizeSearch sonrası: küçük harf, Türkçe karaktersiz) */
const NOISE = new Set([
  "san", "sanayi", "sanayii", "tic", "ticaret", "ltd", "limited", "sti", "sirketi", "sirket",
  "as", "a", "s", "anonim", "ve", "ith", "ihr", "ithalat", "ihracat", "paz", "pazarlama",
  "dis", "hizm", "hiz", "hizmetleri", "hizmet", "dan", "danismanlik", "muh", "muhendislik",
  "ins", "insaat", "taah", "taahhut", "ltdsti", "sanve", "ticltd",
]);

/** Adın anlamlı kelimeleri. Binlerce firma karşılaştırılırken bir kez hesaplanıp saklanır. */
export function firmTokens(name: string): string[] {
  return normalizeSearch(name)
    .split(" ")
    .filter((token) => token && !NOISE.has(token));
}

/** Kelimeler aynı ya da biri ötekinin başı ("aydin" ~ "aydinlar") */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.startsWith(short);
}

export function similarFirmNames(written: string, official: string): boolean {
  return similarFirmTokens(firmTokens(written), firmTokens(official));
}

export function similarFirmTokens(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;

  // Sayılar birebir tutmalı ("TEST FİRMA 1" ≠ "TEST FİRMA 12")
  if (a.some((token) => /\d/.test(token) && !b.includes(token))) return false;

  // Bitişik/ayrık yazım: "EKO PACK" ~ "EKOPACK"
  const joinedA = a.join("");
  const joinedB = b.join("");
  if (joinedA.length >= 5 && (joinedB.startsWith(joinedA) || joinedA.startsWith(joinedB))) return true;

  // İlk anlamlı kelime tutmalı
  if (!sameWord(a[0], b[0])) return false;
  if (a.length === 1) return a[0].length >= 4;
  // Uzmanın yazdığı kelimeler unvanda geçmeli; üç ve daha çok kelimede biri eksik olabilir
  const common = a.filter((token) => b.some((other) => sameWord(token, other))).length;
  return common >= (a.length >= 3 ? a.length - 1 : a.length);
}

/* ---------- Yazım hatası ---------- */

/** Harf farkı; yan yana iki harfin yer değiştirmesi tek fark sayılır. limit aşılınca limit + 1 döner */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let older: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1];
      let cost = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, older[j - 2] + 1);
      current.push(cost);
    }
    if (Math.min(...current) > limit) return limit + 1;
    older = previous;
    previous = current;
  }
  return previous[b.length];
}

/**
 * Aynı adın hatalı yazımı mı? Boşluksuz adlar karşılaştırılır:
 *   "ekopcak" ~ "ekopack", "termodizyn" ~ "termodizayn"
 * Sayısı farklı olan ("visys1" / "visys2") ve kısa adlar benzer sayılmaz.
 */
export function isTypoOf(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 6 || a[0] !== b[0]) return false;
  const limit = Math.min(a.length, b.length) >= 10 ? 2 : 1;
  if (Math.abs(a.length - b.length) > limit) return false;
  if (a.replace(/\D/g, "") !== b.replace(/\D/g, "")) return false;
  return editDistance(a, b, limit) <= limit;
}
