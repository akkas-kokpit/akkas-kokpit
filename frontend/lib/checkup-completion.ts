import type { CheckupData } from "@/lib/checkups";

/**
 * Formun bölümleri ve doluluk oranına sayılan alanları.
 * ÖNEMLİ: Alan listesi backend'deki utils/checkup-completion.ts ile aynı olmalı.
 * Kalite belgeleri sayılmaz (hiç belge seçilmemesi "cevaplanmadı" demek değildir).
 */
export const CHECKUP_SECTIONS: {
  id: string;
  title: string;
  fields: (keyof CheckupData)[];
}[] = [
  {
    id: "bolum-firma",
    title: "Firma bilgileri",
    fields: [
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
    ],
  },
  {
    id: "bolum-kosgeb",
    title: "KOSGEB ve projeler",
    fields: [
      "kosgebMember",
      "kosgebSupport",
      "kosgebProject",
      "tubitakProject",
      "developmentAgencyProject",
    ],
  },
  {
    id: "bolum-fikri-mulkiyet",
    title: "Fikri mülkiyet ve hukuk",
    fields: [
      "hasDesignRegistration",
      "hasPatent",
      "hasUtilityModel",
      "legalConsulting",
      "hasDomesticTrademark",
      "hasForeignTrademark",
    ],
  },
  {
    id: "bolum-dis-ticaret",
    title: "Dış ticaret",
    fields: ["exports", "foreignTradeSupport", "foreignCustomerVisits", "fairParticipation"],
  },
  { id: "bolum-kalite", title: "Kalite belgeleri", fields: [] },
  {
    id: "bolum-belgeler",
    title: "Belgeler",
    fields: ["hasCapacityReport", "hasIndustryRegistry", "hasInvestmentIncentive"],
  },
  {
    id: "bolum-istihdam",
    title: "İstihdam, uyum ve finans",
    fields: [
      "kitchenHygieneCertificate",
      "foreignEmployees",
      "kvkCompliance",
      "insuranceIncentive",
      "employmentSupport",
      "totalAssets",
      "annualRevenue",
    ],
  },
  {
    id: "bolum-profil",
    title: "Firma profili",
    fields: [
      "globalCompanyRelations",
      "departments",
      "otherGovernmentSupports",
      "competitiveAdvantages",
      "targetMarkets",
      "qualityControlTests",
      "productionTechnologies",
      "softwareUsed",
    ],
  },
];

export function isAnswered(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true; // boolean (Evet/Hayır) ve sayılar
}

export function getSectionProgress(data: CheckupData, fields: (keyof CheckupData)[]) {
  const answered = fields.filter((key) => isAnswered(data[key])).length;
  return { answered, total: fields.length };
}

export function getCompletion(data: CheckupData) {
  const fields = CHECKUP_SECTIONS.flatMap((section) => section.fields);
  const { answered, total } = getSectionProgress(data, fields);
  return { answered, total, percent: Math.round((answered / total) * 100) };
}
