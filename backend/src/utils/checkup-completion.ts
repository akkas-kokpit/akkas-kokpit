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
  "contactPersons",
  "products",
  "employeeCount",
  "isInOSB",
  "hasRAndDCenter",
  "hasTechnogirisimBadge",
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
  "hasECommerce",
  "foreignTradeSupport",
  "foreignCustomerVisits",
  "fairParticipation",
  "foreignAdvertising",
  "exportProductTesting",
  "foreignFacilityPlan",
  "carbonFootprintCalculated",
  // Belgeler
  "hasCapacityReport",
  "hasIndustryRegistry",
  "hasInvestmentIncentive",
  // İstihdam, uyum ve finans
  "foreignEmployees",
  "kvkCompliance",
  "insuranceIncentive",
  "employmentSupport",
  "annualRevenue",
  // Firma profili
  "globalCompanyRelations",
  "externalTraining",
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
/** Görüşülen kişi bilgilerinin eksiksiz olup olmadığını kontrol eder. */
function hasCompleteContactPersons(value: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0) {
    return false;
  }

  return value.every((person: unknown) => {
    if (
      typeof person !== "object" ||
      person === null ||
      Array.isArray(person)
    ) {
      return false;
    }

    const contact = person as Record<string, unknown>;

    return ["fullName", "role", "phone", "email"].every(
      (field) =>
        typeof contact[field] === "string" && contact[field].trim() !== "",
    );
  });
}

/** 0–100 arası tam sayı */
export function getCheckupCompletionPercent(
  data: Record<string, unknown>,
): number {
  const answered = CHECKUP_COMPLETION_FIELDS.filter((key) => {
    if (key === "contactPersons") {
      return hasCompleteContactPersons(data.contactPersons);
    }

    return isAnswered(data[key]);
  }).length;

  return CHECKUP_COMPLETION_FIELDS.length > 0
    ? Math.round((answered / CHECKUP_COMPLETION_FIELDS.length) * 100)
    : 0;
}
