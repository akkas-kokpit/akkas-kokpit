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

function tokens(name: string): string[] {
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
  const a = tokens(written);
  const b = tokens(official);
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
