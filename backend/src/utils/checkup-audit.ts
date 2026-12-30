import type { CheckupData, CheckupDetail } from "../types/checkup.js";
import { auditFieldChanges, auditJoin } from "./audit.js";

/**
 * Check-Up kaydında değişenler. Firma bilgileri eski → yeni yazılır; formun
 * kalan soruları bölüm adıyla ("Dış ticaret bölümü değişti") geçer.
 * KVKK: görüşülen kişiler ve ortakların adı, telefonu, e-postası yazılmaz.
 */
const VALUES: Partial<Record<keyof CheckupData, string>> = {
  companyName: "Firma",
  naceCode: "NACE kodu",
  city: "İl",
  district: "İlçe",
  employeeCount: "Çalışan sayısı",
};

const SECTIONS: Record<string, (keyof CheckupData)[]> = {
  "Firma bilgileri": ["hazardClass", "isInOSB", "address", "products", "whiteCollarCount", "blueCollarCount", "engineerCount"],
  "Görüşülen kişiler": ["contactPersons"],
  Ortaklar: ["partners"],
  "KOSGEB ve destekler bölümü": [
    "hasRAndDCenter", "hasRAndDCenterNote", "hasTechnogirisimBadge", "hasTechnogirisimBadgeNote",
    "kosgebMember", "kosgebMemberNote", "kosgebSupport", "kosgebSupportNote", "kosgebProject", "kosgebProjectNote",
    "tubitakProject", "tubitakProjectNote", "developmentAgencyProject", "developmentAgencyProjectNote",
  ],
  "Fikri mülkiyet ve hukuk bölümü": [
    "hasDesignRegistration", "designRegistrationCount", "hasPatent", "patentCount", "hasUtilityModel", "utilityModelCount",
    "legalConsulting", "legalConsultingNote", "hasDomesticTrademark", "domesticTrademarkNote",
    "hasForeignTrademark", "foreignTrademarkNote",
  ],
  "Dış ticaret bölümü": [
    "exports", "exportsNote", "exportSharePercent", "exportCountries", "hasECommerce",
    "foreignTradeSupport", "foreignTradeSupportNote", "foreignCustomerVisits", "foreignCustomerVisitsNote",
    "fairParticipation", "fairParticipationNote", "foreignAdvertising", "foreignAdvertisingNote",
    "exportProductTesting", "exportProductTestingNote", "foreignFacilityPlan", "foreignFacilityPlanNote",
    "carbonFootprintCalculated", "carbonFootprintCalculatedNote",
  ],
  "Kalite belgeleri": ["qualityCertificates", "otherQualityCertificates"],
  "Belgeler bölümü": [
    "hasCapacityReport", "capacityReportNote", "capacityReportExpiresAt",
    "hasIndustryRegistry", "industryRegistryNote", "hasInvestmentIncentive", "investmentIncentiveNote",
    "investmentIncentiveStartDate", "investmentIncentiveEndDate",
  ],
  "İstihdam, uyum ve finans bölümü": [
    "foreignEmployees", "foreignEmployeesNote", "kvkCompliance", "kvkComplianceNote", "annualRevenue",
    "insuranceIncentive", "insuranceIncentiveNote", "employmentSupport", "employmentSupportNote",
  ],
  "Firma profili bölümü": [
    "departments", "otherGovernmentSupports", "competitiveAdvantages", "targetMarkets", "qualityControlTests",
    "globalCompanyRelations", "globalCompanyRelationsNote", "productionTechnologies", "softwareUsed",
    "externalTraining", "externalTrainingNote", "companyOpinions", "consultantOpinions",
  ],
};

export function checkupChanges(before: CheckupDetail, after: CheckupDetail): string {
  const differs = (key: keyof CheckupData) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null);
  return auditJoin(
    [
      auditFieldChanges<CheckupData>(before, after, VALUES),
      differs("customerId") && "Kokpit firma bağlantısı değişti",
      ...Object.entries(SECTIONS).map(([label, keys]) => keys.some(differs) && `${label} değişti`),
    ],
    ", ",
  );
}
