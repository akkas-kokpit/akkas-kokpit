import type { CheckupData, CheckupPartner } from "@/lib/checkups";
import type { getCompletion } from "@/lib/checkup-completion";

// ---------------------------------------------------------------
// Tipler
// ---------------------------------------------------------------

export type ContactPerson = CheckupData["contactPersons"][number];

export type SetField = <K extends keyof CheckupData>(
  key: K,
  value: CheckupData[K],
) => void;

export type FieldErrors = Record<string, string>;

/** Bölüm bileşenlerinin ortak aldığı props */
export type SectionProps = {
  values: CheckupData;
  set: SetField;
  fieldErrors: FieldErrors;
};

export type Completion = ReturnType<typeof getCompletion>;

// ---------------------------------------------------------------
// Boş değerler
// ---------------------------------------------------------------

export const EMPTY_CHECKUP: CheckupData = {
  customerId: null,
  companyName: "",
  naceCode: null,
  hazardClass: null,
  city: null,
  district: null,
  address: null,
  isInOSB: null,
  contactPersons: [],
  employeeCount: null,
  whiteCollarCount: null,
  blueCollarCount: null,
  engineerCount: null,
  products: null,
  partners: [],
  hasRAndDCenter: null,
  hasRAndDCenterNote: null,
  hasTechnogirisimBadge: null,
  hasTechnogirisimBadgeNote: null,
  kosgebMember: null,
  kosgebMemberNote: null,
  kosgebSupport: null,
  kosgebSupportNote: null,
  kosgebProject: null,
  kosgebProjectNote: null,
  tubitakProject: null,
  tubitakProjectNote: null,
  developmentAgencyProject: null,
  developmentAgencyProjectNote: null,
  hasDesignRegistration: null,
  designRegistrationCount: null,
  hasPatent: null,
  patentCount: null,
  hasUtilityModel: null,
  utilityModelCount: null,
  legalConsulting: null,
  legalConsultingNote: null,
  hasDomesticTrademark: null,
  domesticTrademarkNote: null,
  hasForeignTrademark: null,
  foreignTrademarkNote: null,
  exports: null,
  exportsNote: null,
  exportSharePercent: null,
  exportCountries: null,
  hasECommerce: null,
  foreignTradeSupport: null,
  foreignTradeSupportNote: null,
  foreignCustomerVisits: null,
  foreignCustomerVisitsNote: null,
  fairParticipation: null,
  fairParticipationNote: null,
  foreignAdvertising: null,
  foreignAdvertisingNote: null,
  exportProductTesting: null,
  exportProductTestingNote: null,
  foreignFacilityPlan: null,
  foreignFacilityPlanNote: null,
  carbonFootprintCalculated: null,
  carbonFootprintCalculatedNote: null,
  qualityCertificates: [],
  hasCapacityReport: null,
  capacityReportNote: null,
  capacityReportExpiresAt: null,
  hasIndustryRegistry: null,
  industryRegistryNote: null,
  hasInvestmentIncentive: null,
  investmentIncentiveNote: null,
  investmentIncentiveStartDate: null,
  investmentIncentiveEndDate: null,
  foreignEmployees: null,
  foreignEmployeesNote: null,
  kvkCompliance: null,
  kvkComplianceNote: null,
  annualRevenue: null,
  insuranceIncentive: null,
  insuranceIncentiveNote: null,
  employmentSupport: null,
  employmentSupportNote: null,
  departments: null,
  otherGovernmentSupports: null,
  competitiveAdvantages: null,
  targetMarkets: null,
  qualityControlTests: null,
  globalCompanyRelations: null,
  globalCompanyRelationsNote: null,
  productionTechnologies: null,
  softwareUsed: null,
  externalTraining: null,
  externalTrainingNote: null,
  otherQualityCertificates: null,
  companyOpinions: null,
  consultantOpinions: null,
};

export const EMPTY_PARTNER: CheckupPartner = {
  fullName: "",
  sharePercent: null,
  education: null,
};

export const EMPTY_CONTACT: ContactPerson = {
  fullName: "",
  role: "",
  phone: "",
  email: "",
};

/** Sayı alanı için: boşsa ya da geçersizse null */
export function toCount(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

// ---------------------------------------------------------------
// Doğrulama
// ---------------------------------------------------------------

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

/** İstemci tarafı zorunlu alan kontrolü. Sorun yoksa null döner. */
export function validateCheckup(
  values: CheckupData,
): { fieldErrors: FieldErrors; message: string } | null {
  if (!values.companyName.trim()) {
    return {
      fieldErrors: { companyName: "Firma adı / ünvanı zorunludur." },
      message: "Lütfen zorunlu alanları doldurun.",
    };
  }

  const errors: FieldErrors = {};

  values.contactPersons.forEach((person, index) => {
    const prefix = `contactPersons.${index}`;

    if (!person.fullName.trim())
      errors[`${prefix}.fullName`] = "Ad soyad zorunludur.";
    if (!person.role.trim()) errors[`${prefix}.role`] = "Görevi zorunludur.";
    if (!person.phone.trim()) errors[`${prefix}.phone`] = "Telefon zorunludur.";

    const email = person.email.trim();
    if (!email) {
      errors[`${prefix}.email`] = "E-posta zorunludur.";
    } else if (!EMAIL_PATTERN.test(email)) {
      errors[`${prefix}.email`] = "Geçerli bir e-posta adresi girin.";
    }
  });

  const hasContactErrors = Object.keys(errors).length > 0;

  // Yatırım teşvik belgesi "Var" ise yatırım başlangıç ve bitiş tarihi zorunlu
  if (values.hasInvestmentIncentive === true) {
    const start = values.investmentIncentiveStartDate;
    const end = values.investmentIncentiveEndDate;
    if (!start) errors.investmentIncentiveStartDate = "Başlangıç tarihi zorunludur.";
    if (!end) errors.investmentIncentiveEndDate = "Bitiş tarihi zorunludur.";
    if (start && end && end < start) {
      errors.investmentIncentiveEndDate = "Bitiş tarihi başlangıç tarihinden önce olamaz.";
    }
  }

  if (Object.keys(errors).length > 0) {
    return {
      fieldErrors: errors,
      message: hasContactErrors
        ? "Görüşülen kişilerin zorunlu bilgilerini kontrol edin."
        : "Yatırım teşvik belgesinin başlangıç ve bitiş tarihlerini girin.",
    };
  }

  return null;
}

/**
 * Bir alan değişince onun ve alt alanlarının hatalarını temizler
 * (ör. "contactPersons" değişince "contactPersons.0.email" de silinir).
 */
export function clearFieldErrors(
  errors: FieldErrors,
  key: string,
): FieldErrors {
  const prefix = `${key}.`;
  const stale = Object.keys(errors).filter(
    (item) => item === key || item.startsWith(prefix),
  );
  if (stale.length === 0) return errors;

  const next = { ...errors };
  stale.forEach((item) => delete next[item]);
  return next;
}

/** Kaydetme hatasında ilk hatalı alana git ve odakla */
export function focusFirstError() {
  window.setTimeout(() => {
    const target =
      document.querySelector<HTMLElement>('form [aria-invalid="true"]') ??
      document.querySelector<HTMLElement>('[data-error="true"]');

    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.focus({ preventScroll: true });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, 50);
}
