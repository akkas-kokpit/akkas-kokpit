import { apiFetch } from "@/lib/api";

// ---------------------------------------------------------------
// Tipler (backend: src/types/checkup.ts ile aynı yapı)
// ---------------------------------------------------------------

export type HazardClass = "LESS_HAZARDOUS" | "HAZARDOUS" | "VERY_HAZARDOUS";

export type QualityCertificate =
  | "ISO_9001"
  | "ISO_10002"
  | "ISO_14001"
  | "ISO_22000"
  | "ISO_27001"
  | "ISO_45001"
  | "ISO_50001";

type Person = { id: number; firstName: string; lastName: string };

/** Evet / Hayır sorusu. null = cevaplanmadı */
export type YesNo = boolean | null;

/** İşletme ortağı */
export type CheckupPartner = {
  fullName: string;
  sharePercent: number | null;
  education: string | null;
};

/** Görüşülen kişinin iletişim bilgileri */
export type CheckupContactPerson = {
  fullName: string;
  role: string;
  phone: string;
  email: string;
};

export type CheckupData = {
  /**
   * Firma listeden seçildiyse firma numarası. Sadece kaydederken gönderilir;
   * açılan kayıtta null'dır (firma adı değişmezse sunucu bağlantıyı korur).
   * Zorunlu alan: isteğe bağlı (?) olursa alan türü süzen yardımcı tipler bozulur.
   */
  customerId: number | null;

  // Firma bilgileri
  companyName: string;
  naceCode: string | null;
  hazardClass: HazardClass | null;

  /** İl (Türkiye il listesindeki yazımıyla) */
  city: string | null;
  /** İlçe */
  district: string | null;
  /** Açık adres: mahalle, cadde, sokak, no */
  address: string | null;
  isInOSB: boolean | null;

  // Görüşülen kişiler
  contactPersons: CheckupContactPerson[];

  employeeCount: number | null;
  whiteCollarCount: number | null;
  blueCollarCount: number | null;
  engineerCount: number | null;
  products: string | null;
  partners: CheckupPartner[];

  hasRAndDCenter: YesNo;
  hasRAndDCenterNote: string | null;
  hasTechnogirisimBadge: YesNo;
  hasTechnogirisimBadgeNote: string | null;

  // KOSGEB ve projeler
  kosgebMember: YesNo;
  kosgebMemberNote: string | null;
  kosgebSupport: YesNo;
  kosgebSupportNote: string | null;
  kosgebProject: YesNo;
  kosgebProjectNote: string | null;
  tubitakProject: YesNo;
  tubitakProjectNote: string | null;
  developmentAgencyProject: YesNo;
  developmentAgencyProjectNote: string | null;

  // Fikri mülkiyet ve hukuk
  hasDesignRegistration: YesNo;
  designRegistrationCount: number | null;
  hasPatent: YesNo;
  patentCount: number | null;
  hasUtilityModel: YesNo;
  utilityModelCount: number | null;
  legalConsulting: YesNo;
  legalConsultingNote: string | null;
  hasDomesticTrademark: YesNo;
  domesticTrademarkNote: string | null;
  hasForeignTrademark: YesNo;
  foreignTrademarkNote: string | null;

  // Dış ticaret
  exports: YesNo;
  exportsNote: string | null;
  /** İhracatın satışlara oranı (%), 0–100 */
  exportSharePercent: number | null;
  exportCountries: string | null;
  hasECommerce: boolean | null;
  foreignTradeSupport: YesNo;
  foreignTradeSupportNote: string | null;
  foreignCustomerVisits: YesNo;
  foreignCustomerVisitsNote: string | null;
  fairParticipation: YesNo;
  fairParticipationNote: string | null;
  foreignAdvertising: YesNo;
  foreignAdvertisingNote: string | null;
  exportProductTesting: YesNo;
  exportProductTestingNote: string | null;
  foreignFacilityPlan: YesNo;
  foreignFacilityPlanNote: string | null;
  carbonFootprintCalculated: YesNo;
  carbonFootprintCalculatedNote: string | null;

  // Kalite belgeleri
  qualityCertificates: QualityCertificate[];

  // Belgeler
  hasCapacityReport: YesNo;
  capacityReportNote: string | null;
  capacityReportExpiresAt: string | null; // YYYY-AA-GG
  hasIndustryRegistry: YesNo;
  industryRegistryNote: string | null;
  hasInvestmentIncentive: YesNo;
  investmentIncentiveNote: string | null;
  investmentIncentiveStartDate: string | null; // YYYY-AA-GG
  investmentIncentiveEndDate: string | null; // YYYY-AA-GG

  // İstihdam, uyum ve finans
  foreignEmployees: YesNo;
  foreignEmployeesNote: string | null;
  kvkCompliance: YesNo;
  kvkComplianceNote: string | null;
  annualRevenue: string | null;
  insuranceIncentive: YesNo;
  insuranceIncentiveNote: string | null;
  employmentSupport: YesNo;
  employmentSupportNote: string | null;

  // Firma profili
  departments: string | null;
  otherGovernmentSupports: string | null;
  competitiveAdvantages: string | null;
  targetMarkets: string | null;
  qualityControlTests: string | null;
  globalCompanyRelations: YesNo;
  globalCompanyRelationsNote: string | null;
  productionTechnologies: string | null;
  softwareUsed: string | null;
  externalTraining: YesNo;
  externalTrainingNote: string | null;
  otherQualityCertificates: string | null;
  companyOpinions: string | null;
  consultantOpinions: string | null;
};

export type Checkup = CheckupData & {
  id: number;
  createdAt: string;
  updatedAt: string;
  createdBy: Person;
  updatedBy: Person;
};

export type CheckupListItem = {
  id: number;
  companyName: string;
  naceCode: string | null;
  hazardClass: HazardClass | null;
  contactPersons: CheckupContactPerson[];
  employeeCount: number | null;
  createdAt: string;
  updatedAt: string;
  createdBy: Person;
  updatedBy: Person;
  /** Formun doluluk oranı (0–100) */
  completionPercent: number;
  /** Firma analiz raporunun durumu */
  report: {
    status: "NONE" | "DRAFT" | "APPROVED";
    /** Onaylı PDF varsa onay tarihi */
    approvedAt: string | null;
    /** Son rapor yüklendikten sonra firma bilgileri değişti mi */
    isOutdated: boolean;
  };
};

// ---------------------------------------------------------------
// Etiketler
// ---------------------------------------------------------------

export const HAZARD_LABELS: Record<HazardClass, string> = {
  LESS_HAZARDOUS: "Az tehlikeli",
  HAZARDOUS: "Tehlikeli",
  VERY_HAZARDOUS: "Çok tehlikeli",
};

export const QUALITY_CERTIFICATES: {
  value: QualityCertificate;
  code: string;
  label: string;
}[] = [
  { value: "ISO_9001", code: "ISO 9001", label: "Kalite" },
  { value: "ISO_10002", code: "ISO 10002", label: "Müşteri memnuniyeti" },
  { value: "ISO_14001", code: "ISO 14001", label: "Çevre" },
  { value: "ISO_22000", code: "ISO 22000", label: "Gıda güvenliği" },
  { value: "ISO_27001", code: "ISO 27001", label: "Bilgi güvenliği" },
  { value: "ISO_45001", code: "ISO 45001", label: "İş sağlığı ve güvenliği" },
  { value: "ISO_50001", code: "ISO 50001", label: "Enerji yönetimi" },
];

/**
 * Yıllık ciro aralıkları. Veritabanına `value` (kod) kaydedilir,
 * ekranda ve PDF'te `label` gösterilir. Etiket değişirse eski kayıtlar bozulmaz.
 */
export const ANNUAL_REVENUE_OPTIONS = [
  { value: "1-10M", label: "1–10 milyon TL" },
  { value: "10-50M", label: "10–50 milyon TL" },
  { value: "50-100M", label: "50–100 milyon TL" },
  { value: "100-250M", label: "100–250 milyon TL" },
  { value: "250M-1B", label: "250 milyon–1 milyar TL" },
  { value: "1B+", label: "1 milyar TL ve üzeri" },
] as const;

/** Kayıtlı ciro kodunu okunur hale getirir (eski serbest metin kayıtlar olduğu gibi döner) */
export function annualRevenueLabel(value: string | null): string | null {
  if (!value) return null;
  return (
    ANNUAL_REVENUE_OPTIONS.find((option) => option.value === value)?.label ??
    value
  );
}

// ---------------------------------------------------------------
// API çağrıları
// ---------------------------------------------------------------

export async function fetchCheckups(): Promise<CheckupListItem[]> {
  const data = await apiFetch<{ checkups: CheckupListItem[] }>("/checkups");
  return data.checkups;
}

/** Raporlar sayfası: tüm firmaların bütün form cevapları (filtreler için) */
export async function fetchCheckupDetails(): Promise<Checkup[]> {
  const data = await apiFetch<{ checkups: Checkup[] }>("/checkups/details");
  return data.checkups;
}

export async function fetchCheckup(id: number): Promise<Checkup> {
  const data = await apiFetch<{ checkup: Checkup }>(`/checkups/${id}`);
  return data.checkup;
}

export async function createCheckup(payload: CheckupData): Promise<Checkup> {
  const data = await apiFetch<{ checkup: Checkup }>("/checkups", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return data.checkup;
}

export async function updateCheckup(
  id: number,
  payload: CheckupData,
): Promise<Checkup> {
  const data = await apiFetch<{ checkup: Checkup }>(`/checkups/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  return data.checkup;
}

export async function deleteCheckup(id: number): Promise<void> {
  await apiFetch<{ success: boolean }>(`/checkups/${id}`, { method: "DELETE" });
}

// ---------------------------------------------------------------
// Benzer firma adı kontrolü
// ---------------------------------------------------------------

const COMPANY_SUFFIXES = new Set([
  "ltd",
  "sti",
  "ltdsti",
  "limited",
  "sirketi",
  "sirket",
  "as",
  "anonim",
  "tic",
  "ticaret",
  "san",
  "sanayi",
  "ve",
  "inc",
  "co",
  "gmbh",
]);

/** Türkçe karakter, büyük/küçük harf, noktalama ve şirket eklerini yok sayar */
export function normalizeCompanyName(name: string): string {
  return name
    .toLocaleLowerCase("tr-TR")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/\./g, "") // "A.Ş." → "as", "Ltd." → "ltd"
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !COMPANY_SUFFIXES.has(word))
    .join("");
}

/** Kayıtlı firmalar arasında benzer isimli olanları döndürür */
export async function findSimilarCheckups(
  companyName: string,
  excludeId: number | null,
): Promise<CheckupListItem[]> {
  const target = normalizeCompanyName(companyName);
  if (!target) return [];

  const checkups = await fetchCheckups();
  return checkups.filter(
    (item) =>
      item.id !== excludeId &&
      normalizeCompanyName(item.companyName) === target,
  );
}

