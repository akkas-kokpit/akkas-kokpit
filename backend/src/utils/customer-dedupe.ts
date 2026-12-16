/**
 * Cari listesindeki yinelenen firmaları birleştirme kuralları.
 *
 * Firma kimliği "Ünvan" sütunudur. "Firma Adı" sütunu carinin bizdeki birimidir
 * (AKER, OSGB, DANIŞMANLIK…); karşılaştırmada kullanılmaz.
 *
 * 1. Aynı vergi no / TC + benzer ünvan  -> tek firma (bilgisi en dolu satır tutulur)
 * 2. Aynı numara ama ünvanlar çok farklı -> ayrı firmalar, "kontrol" olarak işaretlenir
 * 3. Numarası olmayan satırlar          -> sade ünvan + şehir aynıysa tek firma
 */
import { createHash } from "node:crypto";

import { normalizeSearch } from "./customer-search.js";

export type CustomerRow = {
  /** Excel satır numarası */
  row: number;
  /** Excel "Firma Adı": carinin bizdeki birimi (AKER, OSGB…) */
  name: string | null;
  /** Excel "Ünvan": firmanın kendisi */
  title: string | null;
  address1: string | null;
  address2: string | null;
  district: string | null;
  city: string | null;
  taxOffice: string | null;
  taxNumber: string | null;
  tcNo: string | null;
  /** Excel "Cari Kart Kodu" (DİA; grup şirketine göre) */
  code?: string | null;
};

export type DedupeGroup = {
  /** Veritabanındaki kalıcı anahtar */
  key: string;
  /** Tutulan satır */
  kept: CustomerRow;
  /** Bu firmaya birleştirilen diğer satırlar */
  merged: CustomerRow[];
  /** Aynı numarada başka (benzemeyen) firmalar da var: elle kontrol edilmeli */
  needsReview: boolean;
};

const digits = (value: string | null) => (value ?? "").replace(/\D/g, "");

/** Ad karşılaştırmasında anlam taşımayan şirket türü / ticaret kelimeleri */
const NOISE = new Set([
  "ltd", "limited", "sti", "ltdsti", "sirketi", "sirket", "srk", "as", "a", "s",
  "anonim", "san", "sanayi", "sanayii", "tic", "ticaret", "ve", "ith", "ithalat",
  "ihr", "ihracat", "paz", "pazarlama", "ltd.sti", "ins", "insaat", "taah", "taahhut",
  "dis", "ic", "hiz", "hizm", "hizmetleri", "hizmet", "turizm", "tur", "koll", "kollektif",
  "komandit", "kom", "sirk", "ortakligi", "ort", "veya", "end", "endustri", "endustriyel",
]);

/** "ABC Makina San. ve Tic. Ltd. Şti." -> ["abc", "makina"] */
export function coreTokens(value: string | null): string[] {
  return normalizeSearch(value ?? "")
    .split(" ")
    .filter((t) => t && !NOISE.has(t));
}

function overlap(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const setB = new Set(b);
  return a.filter((t) => setB.has(t)).length / Math.min(a.length, b.length);
}

export function similar(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false;
  if (a.join(" ") === b.join(" ")) return true;
  // İlk kelime aynı (çoğu zaman firmanın asıl adı) ve en az 3 harf
  if (a[0] === b[0] && a[0].length >= 3) return true;
  return overlap(a, b) >= 0.6;
}

/** Satırın bilgi doluluğu: tutulacak satırı seçmek için */
function richness(r: CustomerRow) {
  const fields = [r.name, r.title, r.address1, r.address2, r.district, r.city, r.taxOffice, r.taxNumber, r.tcNo];
  return fields.filter(Boolean).length * 1000 + (r.title?.length ?? 0) + (r.address1?.length ?? 0) / 100;
}

/** Birleştirmenin gerekçesi; risk sırasıyla (0 en güvenli) */
export const MATCH_REASONS = [
  "Ünvan aynı, yazım farkı",
  "Ünvan benzer",
  "Yalnız ilk kelime aynı",
  "Dolaylı benzerlik (zincir)",
  "Numarasız: ünvan + şehir aynı",
] as const;
export type MatchReason = (typeof MATCH_REASONS)[number];

/** Birleşen satır, tutulan satıra hangi kuralla bağlandı */
export function matchReason(kept: CustomerRow, other: CustomerRow): MatchReason {
  if (!idNumber(kept)) return "Numarasız: ünvan + şehir aynı";
  const pairs: [string[], string[]][] = [[coreTokens(kept.title), coreTokens(other.title)]];
  if (pairs.some(([a, b]) => a.length && a.join(" ") === b.join(" "))) return "Ünvan aynı, yazım farkı";
  if (pairs.some(([a, b]) => overlap(a, b) >= 0.6)) return "Ünvan benzer";
  if (pairs.some(([a, b]) => a.length && b.length && a[0] === b[0] && a[0].length >= 3)) return "Yalnız ilk kelime aynı";
  return "Dolaylı benzerlik (zincir)";
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

/** Vergi no (10 hane) ya da TC (11 hane); yoksa null */
export function idNumber(r: CustomerRow): string | null {
  const tax = digits(r.taxNumber);
  const tc = digits(r.tcNo);
  if (tax.length === 10 || tax.length === 11) return tax;
  if (tc.length === 11) return tc;
  return tax || null;
}

export function dedupeCustomers(rows: CustomerRow[]): DedupeGroup[] {
  const byNumber = new Map<string, CustomerRow[]>();
  const noNumber = new Map<string, CustomerRow[]>();

  for (const r of rows) {
    const id = idNumber(r);
    if (id) {
      const list = byNumber.get(id) ?? [];
      list.push(r);
      byNumber.set(id, list);
    } else {
      const k = `${coreTokens(r.title).join(" ") || normalizeSearch(r.title ?? "")}|${normalizeSearch(r.city ?? "")}`;
      const list = noNumber.get(k) ?? [];
      list.push(r);
      noNumber.set(k, list);
    }
  }

  const groups: DedupeGroup[] = [];
  const pushGroup = (keyBase: string, members: CustomerRow[], needsReview: boolean) => {
    const sorted = [...members].sort((a, b) => richness(b) - richness(a) || b.row - a.row);
    const kept = sorted[0];
    groups.push({
      key: "C:" + hash(`${keyBase}|${coreTokens(kept.title).join(" ")}`),
      kept,
      merged: sorted.slice(1),
      needsReview,
    });
  };

  for (const [id, list] of byNumber) {
    // Benzer adları kümele (union-find)
    const parent = list.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const tokens = list.map((r) => coreTokens(r.title));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (similar(tokens[i], tokens[j])) {
          parent[find(i)] = find(j);
        }
      }
    }
    const clusters = new Map<number, CustomerRow[]>();
    list.forEach((r, i) => {
      const root = find(i);
      clusters.set(root, [...(clusters.get(root) ?? []), r]);
    });
    const review = clusters.size > 1;
    for (const members of clusters.values()) pushGroup(`N:${id}`, members, review);
  }

  for (const [k, list] of noNumber) pushGroup(`A:${k}`, list, false);

  return groups;
}