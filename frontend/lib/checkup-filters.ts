import {
  ANNUAL_REVENUE_OPTIONS,
  QUALITY_CERTIFICATES,
  type Checkup,
  type CheckupData,
  type QualityCertificate,
  type YesNo,
} from "@/lib/checkups";
import { reportBadgeOf, type CheckupReportBadge } from "@/lib/checkup-reports";
import { CITY_NAMES, toCityName, toDistrictName, TURKEY_LOCATIONS } from "@/lib/turkey-locations";
import type { CheckupListItem } from "@/lib/checkups";

/**
 * Raporlar sayfasındaki filtreler.
 * Sadece cevabı seçmeli olan sorular filtrelenir; yazıyla cevaplanan sorular
 * arama kutusundan aranır.
 */

type KeysOfType<T> = {
  [K in keyof CheckupData]: CheckupData[K] extends T ? K : never;
}[keyof CheckupData];

type YesNoKey = KeysOfType<YesNo>;
type NumberKey = KeysOfType<number | null>;
/** Tarih soruları (YYYY-AA-GG) */
type DateKey =
  | "capacityReportExpiresAt"
  | "investmentIncentiveStartDate"
  | "investmentIncentiveEndDate";

/** Filtrelenen satır: liste bilgisi + formun bütün cevapları */
export type FilterRow = CheckupListItem & { answers: Checkup | null };

export type FilterField =
  | {
      id: string;
      kind: "yesno";
      group: string;
      label: string;
      key: YesNoKey;
      /** Formda "Var / Yok" diye sorulanlar */
      hasLabels?: boolean;
      /** "Var / Evet" ise bağlı sayı: patent adedi, ihracat oranı vb. */
      countKey?: NumberKey;
      /** Bağlı sayının birimi */
      countUnit?: "adet" | "%";
    }
  | {
      id: string;
      kind: "certificate";
      group: string;
      label: string;
      certificate: QualityCertificate;
    }
  | {
      id: string;
      kind: "choice";
      group: string;
      label: string;
      options: { value: string; label: string }[];
      read: (row: FilterRow) => string | null;
      /** Seçenek listesinde olmayan değerin görünen adı */
      format?: (value: string) => string;
    }
  | {
      id: string;
      kind: "text";
      group: string;
      label: string;
      /** Kutuda görünen ipucu */
      placeholder: string;
      read: (row: FilterRow) => string | null;
    }
  | {
      id: string;
      kind: "number";
      group: string;
      label: string;
      key: NumberKey;
      suffix?: string;
    }
  | {
      id: string;
      kind: "date";
      group: string;
      label: string;
      key: DateKey;
    };

export type FilterValue =
  | {
      kind: "values";
      values: string[];
      /** Adedi sorulan sorularda "Var" için en az adet */
      minCount?: number | null;
    }
  | { kind: "range"; min: number | null; max: number | null }
  | { kind: "text"; text: string }
  /** Tarih aralığı, YYYY-AA-GG (iki uç da dahil) */
  | { kind: "dateRange"; from: string | null; to: string | null };

export type ActiveFilter = { fieldId: string; value: FilterValue };

/** Seçmeli sorularda "cevaplanmamış" seçeneğinin değeri */
export const EMPTY = "__empty__";

const yesNo = (
  group: string,
  key: YesNoKey,
  label: string,
  hasLabels = false,
  countKey?: NumberKey,
  countUnit: "adet" | "%" = "adet",
): FilterField => ({ id: key, kind: "yesno", group, key, label, hasLabels, countKey, countUnit });

const count = (
  group: string,
  key: NumberKey,
  label: string,
  suffix?: string,
): FilterField => ({ id: key, kind: "number", group, key, label, suffix });

export const REPORT_BADGE_LABELS: Record<CheckupReportBadge, string> = {
  NONE: "Hazırlanıyor",
  DRAFT: "Onay bekliyor",
  APPROVED: "Onaylandı",
  OUTDATED: "Güncelleme gerekli",
};

/** Analiz raporu durumu (sadece raporu görme yetkisi olanlara) */
export const REPORT_STATUS_FIELD: FilterField = {
  id: "reportStatus",
  kind: "choice",
  group: "Analiz raporu",
  label: "Analiz raporu durumu",
  options: (Object.keys(REPORT_BADGE_LABELS) as CheckupReportBadge[]).map((value) => ({
    value,
    label: REPORT_BADGE_LABELS[value],
  })),
  read: (row) => reportBadgeOf(row.report),
};

/** İl: 81 ilin tamamı */
const CITY_FIELD: FilterField = {
  id: "city",
  kind: "choice",
  group: "Firma bilgileri",
  label: "İl",
  options: CITY_NAMES.map((city) => ({ value: city, label: city })),
  read: (row) => toCityName(row.answers?.city),
};

/** İlçe: değer "İl|İlçe" (farklı illerdeki aynı adlı ilçeler karışmasın) */
const DISTRICT_FIELD: FilterField = {
  id: "district",
  kind: "choice",
  group: "Firma bilgileri",
  label: "İlçe",
  options: [],
  read: (row) => {
    const city = toCityName(row.answers?.city);
    const district = toDistrictName(city, row.answers?.district);
    return city && district ? `${city}|${district}` : null;
  },
  format: (value) => {
    const [city, district] = value.split("|");
    return district ? `${district} / ${city}` : value;
  },
};

/** Yazıyla cevaplanan sorularda "içinde geçen" araması */
const text = (
  group: string,
  id: keyof CheckupData,
  label: string,
  placeholder: string,
): FilterField => ({
  id,
  kind: "text",
  group,
  label,
  placeholder,
  read: (row) => {
    const value = row.answers?.[id];
    return typeof value === "string" ? value : null;
  },
});

/** Sorular Check-Up formundaki sırayla */
export const FILTER_FIELDS: FilterField[] = [
  // Firma bilgileri
  text("Firma bilgileri", "naceCode", "NACE kodu", "ör. 25.11"),
  CITY_FIELD,
  DISTRICT_FIELD,
  text("Firma bilgileri", "address", "Açık adres", "ör. OSB, mahalle"),
  text("Firma bilgileri", "products", "Üretilen ürünler", "ör. kalıp"),
  count("Firma bilgileri", "employeeCount", "Çalışan sayısı", "kişi"),
  count("Firma bilgileri", "whiteCollarCount", "Beyaz yaka", "kişi"),
  count("Firma bilgileri", "blueCollarCount", "Mavi yaka", "kişi"),
  count("Firma bilgileri", "engineerCount", "Mühendis sayısı", "kişi"),
  yesNo("Firma bilgileri", "isInOSB", "OSB içinde"),
  yesNo("Firma bilgileri", "hasRAndDCenter", "Ar-Ge / Tasarım merkezi", true),
  yesNo("Firma bilgileri", "hasTechnogirisimBadge", "Teknogirişim rozeti", true),

  // KOSGEB ve destekler
  yesNo("KOSGEB ve destekler", "kosgebMember", "KOSGEB üyeliği", true),
  yesNo("KOSGEB ve destekler", "kosgebSupport", "KOSGEB desteği alıyor"),
  yesNo("KOSGEB ve destekler", "kosgebProject", "KOSGEB projesi yaptı"),
  yesNo("KOSGEB ve destekler", "tubitakProject", "TÜBİTAK projesi yaptı"),
  yesNo("KOSGEB ve destekler", "developmentAgencyProject", "Kalkınma Ajansı projesi yaptı"),

  // Fikri mülkiyet ve hukuk
  yesNo(
    "Fikri mülkiyet ve hukuk",
    "hasDesignRegistration",
    "Tasarım tescili",
    true,
    "designRegistrationCount",
  ),
  yesNo("Fikri mülkiyet ve hukuk", "hasPatent", "Patent", true, "patentCount"),
  yesNo("Fikri mülkiyet ve hukuk", "hasUtilityModel", "Faydalı model", true, "utilityModelCount"),
  yesNo("Fikri mülkiyet ve hukuk", "legalConsulting", "Hukuk danışmanlığı alıyor"),
  yesNo("Fikri mülkiyet ve hukuk", "hasDomesticTrademark", "Yurt içi tescilli marka", true),
  yesNo("Fikri mülkiyet ve hukuk", "hasForeignTrademark", "Yurt dışı tescilli marka", true),

  // Dış ticaret
  yesNo("Dış ticaret", "exports", "İhracat yapıyor", false, "exportSharePercent", "%"),
  text("Dış ticaret", "exportCountries", "İhracat yaptığı ülkeler", "ör. Almanya"),
  yesNo("Dış ticaret", "hasECommerce", "E-ticaret yapıyor"),
  yesNo("Dış ticaret", "carbonFootprintCalculated", "Karbon ayak izi hesaplandı"),
  yesNo("Dış ticaret", "fairParticipation", "Fuarlara katılıyor"),
  yesNo("Dış ticaret", "foreignCustomerVisits", "Yurt dışı müşteri ziyareti"),
  yesNo("Dış ticaret", "foreignTradeSupport", "Dış ticaret desteği alıyor"),
  yesNo("Dış ticaret", "foreignAdvertising", "Yurt dışı reklam / tanıtım"),
  yesNo("Dış ticaret", "exportProductTesting", "İhracat için ürün testi"),
  yesNo("Dış ticaret", "foreignFacilityPlan", "Yurt dışı ofis / depo planı"),

  // Kalite belgeleri
  ...QUALITY_CERTIFICATES.map(
    (certificate): FilterField => ({
      id: `cert:${certificate.value}`,
      kind: "certificate",
      group: "Kalite belgeleri",
      label: `${certificate.code} – ${certificate.label}`,
      certificate: certificate.value,
    }),
  ),

  // Belgeler
  yesNo("Belgeler", "hasCapacityReport", "Kapasite raporu", true),
  {
    id: "capacityReportExpiresAt",
    kind: "date",
    group: "Belgeler",
    label: "Kapasite raporu bitiş tarihi",
    key: "capacityReportExpiresAt",
  },
  yesNo("Belgeler", "hasIndustryRegistry", "Sanayi sicil belgesi", true),
  yesNo("Belgeler", "hasInvestmentIncentive", "Yatırım teşvik belgesi", true),
  {
    id: "investmentIncentiveStartDate",
    kind: "date",
    group: "Belgeler",
    label: "Yatırım teşvik belgesi başlangıç tarihi",
    key: "investmentIncentiveStartDate",
  },
  {
    id: "investmentIncentiveEndDate",
    kind: "date",
    group: "Belgeler",
    label: "Yatırım teşvik belgesi bitiş tarihi",
    key: "investmentIncentiveEndDate",
  },

  // İstihdam, uyum ve finans
  yesNo("İstihdam, uyum ve finans", "foreignEmployees", "Yabancı çalışan"),
  yesNo("İstihdam, uyum ve finans", "kvkCompliance", "KVK çalışması yapıldı"),
  yesNo("İstihdam, uyum ve finans", "insuranceIncentive", "Sigorta teşviki alıyor"),
  yesNo("İstihdam, uyum ve finans", "employmentSupport", "İstihdam / İŞKUR desteği alıyor"),
  {
    id: "annualRevenue",
    kind: "choice",
    group: "İstihdam, uyum ve finans",
    label: "Yıllık ciro",
    options: ANNUAL_REVENUE_OPTIONS.map((option) => ({ ...option })),
    read: (row) => row.answers?.annualRevenue ?? null,
  },

  // Firma profili
  yesNo("Firma profili", "globalCompanyRelations", "Küresel bir firma ile çalışıyor"),
  yesNo("Firma profili", "externalTraining", "Dışarıdan eğitim alıyor"),
];

/** Panelde bölümlerin sırası: Check-Up formundaki gibi */
export const FILTER_GROUP_ORDER = [
  "Firma bilgileri",
  "KOSGEB ve destekler",
  "Fikri mülkiyet ve hukuk",
  "Dış ticaret",
  "Kalite belgeleri",
  "Belgeler",
  "İstihdam, uyum ve finans",
  "Firma profili",
  "Analiz raporu",
];

// ---------------------------------------------------------------------------
// Seçenekler ve okuma
// ---------------------------------------------------------------------------

/** Filtre penceresinde gösterilen seçenekler */
export function optionsOf(field: FilterField): { value: string; label: string }[] {
  switch (field.kind) {
    case "yesno":
      return [
        { value: "yes", label: field.hasLabels ? "Var" : "Evet" },
        { value: "no", label: field.hasLabels ? "Yok" : "Hayır" },
        { value: EMPTY, label: "Cevaplanmamış" },
      ];
    case "certificate":
      return [
        { value: "yes", label: "Var" },
        { value: "no", label: "Yok" },
      ];
    case "choice":
      return [...field.options, { value: EMPTY, label: "Cevaplanmamış" }];
    case "number":
    case "text":
    case "date":
      return [];
  }
}

/** Satırın bu sorudaki cevabı (seçenek değeri olarak) */
function choiceOf(field: FilterField, row: FilterRow): string {
  switch (field.kind) {
    case "yesno": {
      const value = row.answers?.[field.key] ?? null;
      return value === true ? "yes" : value === false ? "no" : EMPTY;
    }
    case "certificate":
      return row.answers?.qualityCertificates.includes(field.certificate) ? "yes" : "no";
    case "choice":
      return field.read(row) ?? EMPTY;
    case "number":
    case "text":
    case "date":
      return EMPTY;
  }
}

function numberOf(field: FilterField, row: FilterRow): number | null {
  const key = field.kind === "number" ? field.key : field.kind === "yesno" ? field.countKey : undefined;
  if (!key) return null;
  const value = row.answers?.[key];
  return typeof value === "number" ? value : null;
}

function dateOf(field: FilterField, row: FilterRow): string | null {
  if (field.kind !== "date") return null;
  return row.answers?.[field.key] ?? null;
}

/** "2027-01-28" → "28.01.2027" */
export function formatDateValue(value: string): string {
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}

/** Tabloda ve Excel'de gösterilen cevap */
export function displayValue(field: FilterField, row: FilterRow): string {
  if (field.kind === "date") {
    const date = dateOf(field, row);
    return date ? formatDateValue(date) : "—";
  }
  if (field.kind === "text") return field.read(row)?.trim() || "—";
  if (field.kind === "number") {
    const value = numberOf(field, row);
    if (value === null) return "—";
    return field.suffix === "%" ? `%${value}` : String(value);
  }
  const choice = choiceOf(field, row);
  if (choice === EMPTY) return "—";
  const label =
    optionsOf(field).find((option) => option.value === choice)?.label ??
    (field.kind === "choice" && field.format ? field.format(choice) : choice);
  // "Var (3 adet)", "Evet (%15)"
  const amount = choice === "yes" ? numberOf(field, row) : null;
  if (amount === null || field.kind !== "yesno") return label;
  return field.countUnit === "%" ? `${label} (%${amount})` : `${label} (${amount} adet)`;
}

/** "İstanbul" / "istanbul" / "ISTANBUL" aynı sayılsın */
function normalizeText(value: string): string {
  return value.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").replace(/\s+/g, " ").trim();
}

export function matchesFilter(field: FilterField, value: FilterValue, row: FilterRow): boolean {
  if (value.kind === "dateRange") {
    if (!value.from && !value.to) return true;
    const date = dateOf(field, row);
    if (!date) return false;
    if (value.from && date < value.from) return false;
    if (value.to && date > value.to) return false;
    return true;
  }
  if (value.kind === "text") {
    if (field.kind !== "text") return true;
    const query = normalizeText(value.text);
    return !query || normalizeText(field.read(row) ?? "").includes(query);
  }
  if (value.kind === "range") {
    const number = numberOf(field, row);
    if (number === null) return false;
    if (value.min !== null && number < value.min) return false;
    if (value.max !== null && number > value.max) return false;
    return true;
  }
  if (value.values.length === 0) return true;
  const choice = choiceOf(field, row);
  if (!value.values.includes(choice)) return false;
  if (choice === "yes" && value.minCount) {
    return (numberOf(field, row) ?? 0) >= value.minCount;
  }
  return true;
}

/** Etiketteki kısa açıklama: "Var", "50–100 milyon TL, 100–250 milyon TL", "en az 50 kişi" */
export function describeFilter(field: FilterField, value: FilterValue): string {
  if (value.kind === "dateRange") {
    if (value.from && value.to) return `${formatDateValue(value.from)} – ${formatDateValue(value.to)}`;
    if (value.from) return `${formatDateValue(value.from)} ve sonrası`;
    if (value.to) return `${formatDateValue(value.to)} ve öncesi`;
    return "Tümü";
  }
  if (value.kind === "text") return `"${value.text.trim()}"`;
  if (value.kind === "range") {
    const unit = field.kind === "number" && field.suffix && field.suffix !== "%" ? ` ${field.suffix}` : "";
    const show = (n: number) => (field.kind === "number" && field.suffix === "%" ? `%${n}` : `${n}${unit}`);
    if (value.min !== null && value.max !== null) {
      return value.min === value.max ? show(value.min) : `${show(value.min)} – ${show(value.max)}`;
    }
    if (value.min !== null) return `en az ${show(value.min)}`;
    if (value.max !== null) return `en çok ${show(value.max)}`;
    return "Tümü";
  }
  const options = optionsOf(field);
  const labels = value.values.map(
    (item) =>
      options.find((option) => option.value === item)?.label ??
      (field.kind === "choice" && field.format ? field.format(item) : item),
  );
  const text = labels.length ? labels.join(", ") : "Tümü";
  if (!value.minCount || field.kind !== "yesno") return text;
  return field.countUnit === "%"
    ? `${text} (en az %${value.minCount})`
    : `${text} (en az ${value.minCount} adet)`;
}

export function emptyValueOf(field: FilterField): FilterValue {
  if (field.kind === "date") return { kind: "dateRange", from: null, to: null };
  if (field.kind === "text") return { kind: "text", text: "" };
  return field.kind === "number"
    ? { kind: "range", min: null, max: null }
    : { kind: "values", values: [] };
}

export function isFilterSet(value: FilterValue): boolean {
  if (value.kind === "dateRange") return Boolean(value.from || value.to);
  if (value.kind === "text") return value.text.trim() !== "";
  return value.kind === "range"
    ? value.min !== null || value.max !== null
    : value.values.length > 0;
}

/** Seçilen ilin bütün ilçeleri (ilçe filtresinin seçenekleri) */
export function districtOptionsOf(city: string): { value: string; label: string }[] {
  return (TURKEY_LOCATIONS[city] ?? []).map((district) => ({
    value: `${city}|${district}`,
    label: district,
  }));
}
