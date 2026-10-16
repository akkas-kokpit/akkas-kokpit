/**
 * Formun doluluk oranı.
 * ÖNEMLİ: Bu liste frontend'deki lib/checkup-completion.ts ile aynı olmalı.
 * Kalite belgeleri sayılmaz (hiç belge seçilmemesi "cevaplanmadı" demek değildir).
 */
export const CHECKUP_COMPLETION_FIELDS = [
  // Firma bilgileri
  "companyName",
  "naceCode",
  "hazardClass",
  "address",
  "partners",
  "contactPerson",
  "phone",
  "email",
  "products",
  "employeeCount",
  // KOSGEB ve projeler
  "kosgebMember",
  "kosgebSupport",
  "kosgebProject",
  "tubitakProject",
  "developmentAgencyProject",
  // Fikri mülkiyet ve hukuk
  "hasDesignRegistration",
  "hasPatent",
  "hasUtilityModel",
  "legalConsulting",
  "hasDomesticTrademark",
  "hasForeignTrademark",
  // Dış ticaret
  "exports",
  "foreignTradeSupport",
  "foreignCustomerVisits",
  "fairParticipation",
  // Belgeler
  "hasCapacityReport",
  "hasIndustryRegistry",
  "hasInvestmentIncentive",
  // İstihdam, uyum ve finans
  "kitchenHygieneCertificate",
  "foreignEmployees",
  "kvkCompliance",
  "insuranceIncentive",
  "employmentSupport",
  "totalAssets",
  "annualRevenue",
  // Firma profili
  "globalCompanyRelations",
  "departments",
  "otherGovernmentSupports",
  "competitiveAdvantages",
  "targetMarkets",
  "qualityControlTests",
  "productionTechnologies",
  "softwareUsed",
] as const;

export function isAnswered(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true; // boolean (Evet/Hayır) ve sayılar
}

/** 0–100 arası tam sayı */
export function getCheckupCompletionPercent(
  data: Record<string, unknown>,
): number {
  const answered = CHECKUP_COMPLETION_FIELDS.filter((key) =>
    isAnswered(data[key]),
  ).length;
  return Math.round((answered / CHECKUP_COMPLETION_FIELDS.length) * 100);
}
