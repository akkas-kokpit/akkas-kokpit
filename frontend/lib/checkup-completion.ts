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
      "contactPersons",
      "products",
      "employeeCount",
      "isInOSB",
      "hasRAndDCenter",
      "hasTechnogirisimBadge",
    ],
  },
  {
    id: "bolum-kosgeb",
    title: "KOSGEB ve destekler",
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
    fields: [
      "exports",
      "hasECommerce",
      "foreignTradeSupport",
      "foreignCustomerVisits",
      "fairParticipation",
      "foreignAdvertising",
      "exportProductTesting",
      "foreignFacilityPlan",
      "carbonFootprintCalculated",
    ],
  },
  { id: "bolum-kalite", title: "Kalite belgeleri", fields: [] },
  {
    id: "bolum-belgeler",
    title: "Belgeler",
    fields: [
      "hasCapacityReport",
      "hasIndustryRegistry",
      "hasInvestmentIncentive",
    ],
  },
  {
    id: "bolum-istihdam",
    title: "İstihdam, uyum ve finans",
    fields: [
      "foreignEmployees",
      "kvkCompliance",
      "insuranceIncentive",
      "employmentSupport",
      "annualRevenue",
    ],
  },
  {
    id: "bolum-profil",
    title: "Firma profili",
    fields: [
      "globalCompanyRelations",
      "externalTraining",
      "companyOpinions",
      "consultantOpinions",
      "departments",
      "otherGovernmentSupports",
      "competitiveAdvantages",
      "targetMarkets",
      "qualityControlTests",
      "productionTechnologies",
      "softwareUsed",
      "companyOpinions",
      "consultantOpinions",
    ],
  },
];

export function isAnswered(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true; // boolean (Evet/Hayır) ve sayılar
}

export function getSectionProgress(
  data: CheckupData,
  fields: (keyof CheckupData)[],
) {
  // undefined: ekranda gösterilmeyen alan (bkz. checkup-form progressValues)
  const visible = fields.filter((key) => data[key] !== undefined);
  const answered = visible.filter((key) => {
    if (key === "contactPersons") {
      return (
        data.contactPersons.length > 0 &&
        data.contactPersons.every(
          (person) =>
            person.fullName.trim() !== "" &&
            person.role.trim() !== "" &&
            person.phone.trim() !== "" &&
            person.email.trim() !== "",
        )
      );
    }

    return isAnswered(data[key]);
  }).length;

  return { answered, total: visible.length };
}
export function getCompletion(data: CheckupData) {
  const fields = CHECKUP_SECTIONS.flatMap((section) => section.fields);
  const { answered, total } = getSectionProgress(data, fields);

  return {
    answered,
    total,
    percent: total > 0 ? Math.round((answered / total) * 100) : 0,
  };
}
