import { REMOVE_ROW } from "./docx-fill.js";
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
 * Fiyat şekli:
 * - per_person: kişi aralığı için taban fiyat + ilave kişi başı fiyat
 * - unit: kişi başı fiyat (aralık, ilave ve toplam yok)
 * - fixed: sabit fiyat (formda şimdilik kapalı)
 */
export type PricingMode = "per_person" | "unit" | "fixed";

/**
 * Ücret cümlesi etiketi: seçilen fiyat şekline göre belgedeki ücret ifadesini
 * Kokpit yazar. Şablonda varsa formda fiyat şekli seçimi ve OSGB alanları çıkar.
 */
export const PRICE_TEXT_TAG = "ucret_metni";

/**
 * Fiyat şekline göre Kokpit'in yazdığı etiketler. Teklif tablosunda:
 * {fiyat_kapsami}: "1-10 KİŞİ" ya da "KİŞİ BAŞI"; {ilave_kisi_metni}: "200 TL" ya da "-".
 * Şablonda bunlardan biri varsa formda fiyat şekli ve OSGB alanları sorulur.
 */
export const PRICING_TEXT_TAGS = [
  PRICE_TEXT_TAG,
  "fiyat_kapsami",
  "ilave_kisi_metni",
  // Teklif bütçe tablosu (Kişi Sayısı / TOPLAM / İLAVE KİŞİ BAŞI satırları)
  "kisi_sayisi_metni",
  "fiyat_etiketi",
  "fiyat_metni",
  "ilave_etiketi",
  "ilave_metni",
  // Görünmez satır işaretleri: hangi "Nace / Kişi Sayısı" satırının kalacağı
  "aralik_satiri",
  "kisi_basi_satiri",
] as const;

/** Fiyat şekline göre yazılan etiketlerden biri şablonda var mı ({fiyat} yerine geçer) */
export function usesPricingText(tags: readonly string[]): boolean {
  return PRICING_TEXT_TAGS.some((tag) => tags.includes(tag));
}

function hasPricingTextTag(tags: readonly string[]): boolean {
  return usesPricingText(tags);
}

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

/**
 * Şablondaki etiketlerden formda sorulacak ek alanlar. {ucret_metni} varsa
 * kişi aralığı ve ilave kişi fiyatı da sorulur (cümle bunlardan kurulur).
 */
export function detailFieldsOf(tags: readonly string[]): DetailTag[] {
  const present = new Set(tags);
  if (hasPricingTextTag(tags)) {
    // Fiyat cümlesi/tablosu bunlardan kurulur; çalışan sayısı toplam için gerekir
    present.add("calisan_sayisi");
    present.add("kisi_araligi");
    present.add("ilave_kisi_fiyati");
  }
  return DETAIL_TAGS.filter((tag) => present.has(tag));
}

/** Kişi sayısına göre fiyat sorulur mu (kişi aralığı, ilave kişi fiyatı ya da ücret cümlesi varsa) */
export function hasPerPersonPricing(tags: readonly string[]): boolean {
  return (
    tags.includes("kisi_araligi") || tags.includes("ilave_kisi_fiyati") || hasPricingTextTag(tags)
  );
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
  const pricing: PricingMode = !perPerson
    ? "fixed"
    : raw.pricing === "fixed" || raw.pricing === "unit"
      ? raw.pricing
      : "per_person";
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
 * ilave kişi başı fiyat. Sabit fiyatta toplam, girilen fiyattır. Kişi başı
 * fiyatta kişi başı fiyat × çalışan sayısı; bu yalnızca Kokpit'te (liste,
 * ayrıntı) bilgi olarak görünür, belgeye yazılmaz.
 */
export function computeTotal(price: number, details: OfferDetails | null): number | null {
  if (!details) return null;
  if (details.pricing === "unit") return price * (details.calisan_sayisi ?? 0) || null;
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
  if (details.pricing === "unit") {
    // Kişi başı fiyatta aralık, ilave ve toplam yazılmaz
    return {
      odeme_donemi: details.odeme_donemi ?? "",
      tehlike_sinifi: details.tehlike_sinifi ?? "",
      calisan_sayisi: details.calisan_sayisi ? String(details.calisan_sayisi) : "",
      kisi_araligi: "",
      ilave_kisi_fiyati: "-",
      fiyat_kapsami: "KİŞİ BAŞI",
      ilave_kisi_metni: "-",
      // Kişi başında toplam belgeye yazılmaz
      toplam_fiyat: "-",
    };
  }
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
    fiyat_kapsami: fixed ? (employees ? `1-${employees} KİŞİ` : "") : `${details.kisi_araligi ?? ""} KİŞİ`,
    ilave_kisi_metni:
      fixed || details.ilave_kisi_fiyati === undefined ? "-" : `${formatAmount(details.ilave_kisi_fiyati)} TL`,
  };
}

/**
 * {ucret_metni}: belgedeki ücret ifadesi, fiyat şekline göre.
 * - Kişi aralığı: "1-10 KİŞİ ARASI 2.000 TL + KDV İLAVE KİŞİ BAŞI 200 TL + KDV"
 * - Kişi başı:    "KİŞİ BAŞI 500 TL + KDV"
 * - Sabit:        "2.000 TL + KDV"
 * Cümlenin devamı ("olup fatura mukabili aylık ücret ödeyecektir.") şablonda kalır.
 */
export function priceText(details: OfferDetails | null, price: number): string {
  const amount = `${formatAmount(price)} TL + KDV`;
  if (details?.pricing === "unit") return `KİŞİ BAŞI ${amount}`;
  if (details?.pricing === "per_person") {
    const extra = formatAmount(details.ilave_kisi_fiyati ?? 0);
    return `${details.kisi_araligi ?? ""} KİŞİ ARASI ${amount} İLAVE KİŞİ BAŞI ${extra} TL + KDV`;
  }
  return amount;
}

/**
 * Teklif bütçe tablosu (örnek OSGB teklifindeki düzen):
 * - Kişi aralığı: Kişi Sayısı: 1-3 · TOPLAM: 1.650 TL + KDV · İLAVE KİŞİ BAŞI: 550 TL + KDV
 * - Kişi başı:    KİŞİ BAŞI: 550 TL + KDV (kişi sayısı yazmaz, ilave satırı belgeden çıkar)
 * {kisi_sayisi_metni} "Kişi Sayısı:" yazısını da içerir. Şablonda iki "Nace" satırı vardır:
 * {aralik_satiri} olan (Kişi Sayısı hücreli) ve {kisi_basi_satiri} olan (Nace iki sütun
 * boyunca); fiyat şekline göre biri belgeden çıkar, diğerinde işaret boş yazılır.
 */
export function priceTableValues(details: OfferDetails | null, price: number): Record<string, string> {
  const amount = `${formatAmount(price)} TL + KDV`;
  const employees = details?.calisan_sayisi ? String(details.calisan_sayisi) : "";
  if (details?.pricing === "unit") {
    return {
      kisi_sayisi_metni: "",
      aralik_satiri: REMOVE_ROW,
      kisi_basi_satiri: "",
      fiyat_etiketi: "KİŞİ BAŞI:",
      fiyat_metni: amount,
      ilave_etiketi: REMOVE_ROW,
      ilave_metni: "",
    };
  }
  if (details?.pricing === "per_person") {
    return {
      kisi_sayisi_metni: `Kişi Sayısı:  ${details.kisi_araligi ?? ""}`,
      aralik_satiri: "",
      kisi_basi_satiri: REMOVE_ROW,
      fiyat_etiketi: "TOPLAM:",
      fiyat_metni: amount,
      ilave_etiketi: "İLAVE KİŞİ BAŞI:",
      ilave_metni: `${formatAmount(details.ilave_kisi_fiyati ?? 0)} TL + KDV`,
    };
  }
  return {
    kisi_sayisi_metni: employees ? `Kişi Sayısı:  1-${employees}` : "",
    aralik_satiri: "",
    kisi_basi_satiri: REMOVE_ROW,
    fiyat_etiketi: "TOPLAM:",
    fiyat_metni: amount,
    ilave_etiketi: REMOVE_ROW,
    ilave_metni: "",
  };
}
