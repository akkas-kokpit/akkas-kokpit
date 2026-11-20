import { formatAmount } from "./format.js";

/**
 * Şablona göre sorulan ek bilgiler (OSGB: tehlike sınıfı, çalışan sayısı,
 * kişi aralığı, ilave kişi başı fiyat). Bir şablonda bu etiketlerden biri
 * varsa teklif formunda ilgili alan çıkar; yoksa hiç sorulmaz (KVKK).
 */
export const HAZARD_CLASSES = ["AZ TEHLİKELİ", "TEHLİKELİ", "ÇOK TEHLİKELİ"] as const;

/** Fiyatın dönemi (ProKVK: aylık ya da yıllık üyelik) */
export const PAYMENT_PERIODS = ["Aylık", "Yıllık"] as const;

export const DETAIL_TAGS = [
  "odeme_donemi",
  "tehlike_sinifi",
  "calisan_sayisi",
  "kisi_araligi",
  "ilave_kisi_fiyati",
] as const;

export type DetailTag = (typeof DETAIL_TAGS)[number];

/**
 * Fiyat şekli: kişi sayısına göre (kişi aralığı için taban fiyat + ilave
 * kişi başı fiyat) ya da sabit fiyat.
 */
export type PricingMode = "per_person" | "fixed";

export type OfferDetails = {
  pricing?: PricingMode;
  odeme_donemi?: string;
  tehlike_sinifi?: string;
  calisan_sayisi?: number;
  kisi_araligi?: string;
  ilave_kisi_fiyati?: number;
};

export type DetailsInput = {
  pricing?: PricingMode;
  odeme_donemi?: string | null;
  tehlike_sinifi?: string | null;
  calisan_sayisi?: number | null;
  kisi_araligi?: string | null;
  ilave_kisi_fiyati?: number | null;
};

/** Şablondaki etiketlerden formda sorulacak ek alanlar */
export function detailFieldsOf(tags: readonly string[]): DetailTag[] {
  return DETAIL_TAGS.filter((tag) => tags.includes(tag));
}

/** Kişi sayısına göre fiyat sorulur mu (kişi aralığı ya da ilave kişi fiyatı varsa) */
export function hasPerPersonPricing(tags: readonly string[]): boolean {
  return tags.includes("kisi_araligi") || tags.includes("ilave_kisi_fiyati");
}

/** "1-5", "1 - 5" → { from: 1, to: 5 } */
export function parseRange(value: string): { from: number; to: number } | null {
  const match = /^\s*(\d{1,6})\s*-\s*(\d{1,6})\s*$/.exec(value);
  if (!match) return null;
  const from = Number(match[1]);
  const to = Number(match[2]);
  return from <= to ? { from, to } : null;
}

type FieldError = { field: string; message: string };

/**
 * Şablonun istediği ek bilgileri doğrular ve saklanacak hale getirir.
 * Sabit fiyatta kişi aralığı ve ilave kişi fiyatı sorulmaz.
 */
export function normalizeDetails(
  tags: readonly string[],
  input: DetailsInput | undefined,
): { details: OfferDetails | null; errors: FieldError[] } {
  const fields = detailFieldsOf(tags);
  if (fields.length === 0) return { details: null, errors: [] };

  const raw = input ?? {};
  const errors: FieldError[] = [];
  const details: OfferDetails = {};
  const perPerson = hasPerPersonPricing(tags);
  const pricing: PricingMode = perPerson && raw.pricing !== "fixed" ? "per_person" : "fixed";
  if (perPerson) details.pricing = pricing;

  if (fields.includes("odeme_donemi")) {
    const value = (raw.odeme_donemi ?? "").trim().toLocaleLowerCase("tr-TR");
    const period = PAYMENT_PERIODS.find((item) => item.toLocaleLowerCase("tr-TR") === value);
    if (!period) errors.push({ field: "details.odeme_donemi", message: "Aylık ya da yıllık seçin." });
    else details.odeme_donemi = period;
  }

  if (fields.includes("tehlike_sinifi")) {
    const value = (raw.tehlike_sinifi ?? "").trim().toLocaleUpperCase("tr-TR");
    if (!(HAZARD_CLASSES as readonly string[]).includes(value)) {
      errors.push({ field: "details.tehlike_sinifi", message: "Tehlike sınıfını seçin." });
    } else details.tehlike_sinifi = value;
  }

  if (fields.includes("calisan_sayisi")) {
    const value = Number(raw.calisan_sayisi);
    if (!Number.isInteger(value) || value < 1 || value > 100_000) {
      errors.push({ field: "details.calisan_sayisi", message: "Çalışan sayısını girin." });
    } else details.calisan_sayisi = value;
  }

  if (pricing === "per_person") {
    if (fields.includes("kisi_araligi")) {
      const range = parseRange(raw.kisi_araligi ?? "");
      if (!range) {
        errors.push({ field: "details.kisi_araligi", message: "Kişi aralığını 1-5 gibi yazın." });
      } else details.kisi_araligi = `${range.from}-${range.to}`;
    }
    if (fields.includes("ilave_kisi_fiyati")) {
      const value = Number(raw.ilave_kisi_fiyati);
      if (!Number.isInteger(value) || value < 0 || value > 999_999_999) {
        errors.push({ field: "details.ilave_kisi_fiyati", message: "İlave kişi başı fiyatı girin." });
      } else details.ilave_kisi_fiyati = value;
    }
  }

  return { details, errors };
}

/**
 * Toplam: kişi sayısına göre fiyatta taban fiyat + aralığı aşan her kişi için
 * ilave kişi başı fiyat. Sabit fiyatta toplam, girilen fiyattır.
 */
export function computeTotal(price: number, details: OfferDetails | null): number | null {
  if (!details) return null;
  if (details.pricing !== "per_person") return price;
  const range = parseRange(details.kisi_araligi ?? "");
  const extra = details.ilave_kisi_fiyati ?? 0;
  const employees = details.calisan_sayisi ?? 0;
  if (!range) return price;
  return price + Math.max(0, employees - range.to) * extra;
}

/** Şablona yazılacak değerler */
export function detailValues(
  details: OfferDetails | null,
  total: number | null,
): Record<string, string> {
  if (!details) return {};
  const fixed = details.pricing !== "per_person";
  const employees = details.calisan_sayisi;
  return {
    odeme_donemi: details.odeme_donemi ?? "",
    tehlike_sinifi: details.tehlike_sinifi ?? "",
    calisan_sayisi: employees ? String(employees) : "",
    // Sabit fiyatta aralık yerine çalışan sayısı yazılır: "1-10 KİŞİ"
    kisi_araligi: fixed ? (employees ? `1-${employees}` : "") : (details.kisi_araligi ?? ""),
    ilave_kisi_fiyati:
      fixed || details.ilave_kisi_fiyati === undefined ? "-" : formatAmount(details.ilave_kisi_fiyati),
    toplam_fiyat: total !== null ? formatAmount(total) : "",
  };
}
