import { z } from "zod";

import { isValidPhoneList } from "../utils/phone.js";
import { requestEnvelopeSchema } from "./shared.schema.js";

const checkupIdParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz kayıt numarası."),
});

/** Evet / Hayır sorusu. null = cevaplanmadı */
const yesNo = z
  .boolean()
  .nullish()
  .transform((value) => value ?? null);

/** İsteğe bağlı metin. Boş metin null olarak kaydedilir. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `En fazla ${max} karakter olabilir.`)
    .nullish()
    .transform((value) => value || null);

/** İsteğe bağlı adet (çalışan sayısı, patent adedi vb.) */
const optionalCount = z
  .number({ error: "Sayı girilmelidir." })
  .int("Tam sayı girilmelidir.")
  .min(0, "Negatif olamaz.")
  .max(1_000_000, "Değer çok büyük.")
  .nullish()
  .transform((value) => value ?? null);

/** İsteğe bağlı yüzde (0–100, tam sayı) */
const optionalPercent = z
  .number({ error: "Sayı girilmelidir." })
  .int("Tam sayı girilmelidir.")
  .min(0, "Negatif olamaz.")
  .max(100, "100'ü geçemez.")
  .nullish()
  .transform((value) => value ?? null);

const note = optionalText(1000);

const hazardClass = z
  .enum(["LESS_HAZARDOUS", "HAZARDOUS", "VERY_HAZARDOUS"], {
    error: "Tehlike sınıfı geçersiz.",
  })
  .nullish()
  .transform((value) => value ?? null);

const qualityCertificate = z.enum(
  [
    "ISO_9001",
    "ISO_10002",
    "ISO_14001",
    "ISO_22000",
    "ISO_27001",
    "ISO_45001",
    "ISO_50001",
  ],
  { error: "Kalite belgesi geçersiz." },
);

/** Görüşülen kişi - tüm bilgiler zorunludur */
const contactPersonSchema = z.object({
  fullName: z
    .string({ error: "Görüşülen kişinin adı soyadı zorunludur." })
    .trim()
    .min(1, "Ad soyad zorunludur.")
    .max(150, "Ad soyad en fazla 150 karakter olabilir."),

  role: z
    .string({ error: "Görevi zorunludur." })
    .trim()
    .min(1, "Görevi zorunludur.")
    .max(150, "Görevi en fazla 150 karakter olabilir."),

  phone: z
    .string({ error: "Telefon numarası zorunludur." })
    .trim()
    .min(1, "Telefon numarası zorunludur.")
    .refine(
      (value) => isValidPhoneList(value),
      "Geçerli bir telefon numarası girin.",
    ),

  email: z
    .string({ error: "E-posta adresi zorunludur." })
    .trim()
    .min(1, "E-posta adresi zorunludur.")
    .email("Geçerli bir e-posta adresi girin."),
});

const partner = z.object({
  fullName: z
    .string({ error: "Ortak adı soyadı zorunludur." })
    .trim()
    .min(1, "Ortak adı soyadı zorunludur.")
    .max(150, "Ad soyad en fazla 150 karakter olabilir."),
  sharePercent: z
    .number({ error: "Ortaklık yüzdesi sayı olmalıdır." })
    .min(0, "Ortaklık yüzdesi negatif olamaz.")
    .max(100, "Ortaklık yüzdesi 100'ü geçemez.")
    .nullish()
    .transform((value) => value ?? null),
  education: optionalText(150),
});

const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
  .nullish()
  .or(z.literal(""))
  .transform((value) => value || null);

export const checkupBodySchema = z.object({
  /** Firma listeden seçildiyse firma numarası (yoksa sunucu adla eşleştirir) */
  customerId: z.number().int().positive().nullable().optional(),

  // --- Firma bilgileri ---
  companyName: z
    .string()
    .trim()
    .min(1, "Firma adı / ünvanı zorunludur.")
    .max(200, "Firma adı en fazla 200 karakter olabilir."),
  naceCode: optionalText(50),
  hazardClass,
  isInOSB: yesNo,
  city: optionalText(100),
  district: optionalText(100),
  address: optionalText(500),

  // Bir firmayla görüşülen kişiler
  contactPersons: z.array(contactPersonSchema).default([]),

  employeeCount: optionalCount,
  whiteCollarCount: optionalCount,
  blueCollarCount: optionalCount,
  engineerCount: optionalCount,
  products: note,
  partners: z
    .array(partner)
    .max(20, "En fazla 20 ortak girilebilir.")
    .nullish()
    .transform((value) => value ?? [])
    .refine(
      (list) =>
        list.reduce((total, item) => total + (item.sharePercent ?? 0), 0) <=
        100,
      "Ortaklık yüzdelerinin toplamı 100'ü geçemez.",
    ),
  hasRAndDCenter: yesNo,
  hasRAndDCenterNote: note,
  hasTechnogirisimBadge: yesNo,
  hasTechnogirisimBadgeNote: note,

  // --- KOSGEB ve projeler ---
  kosgebMember: yesNo,
  kosgebMemberNote: note,
  kosgebSupport: yesNo,
  kosgebSupportNote: note,
  kosgebProject: yesNo,
  kosgebProjectNote: note,
  tubitakProject: yesNo,
  tubitakProjectNote: note,
  developmentAgencyProject: yesNo,
  developmentAgencyProjectNote: note,

  // --- Fikri mülkiyet ve hukuk ---
  hasDesignRegistration: yesNo,
  designRegistrationCount: optionalCount,
  hasPatent: yesNo,
  patentCount: optionalCount,
  hasUtilityModel: yesNo,
  utilityModelCount: optionalCount,
  legalConsulting: yesNo,
  legalConsultingNote: note,
  hasDomesticTrademark: yesNo,
  domesticTrademarkNote: note,
  hasForeignTrademark: yesNo,
  foreignTrademarkNote: note,

  // --- Dış ticaret ---
  exports: yesNo,
  exportsNote: note,
  exportSharePercent: optionalPercent,
  exportCountries: note,
  hasECommerce: yesNo,
  foreignTradeSupport: yesNo,
  foreignTradeSupportNote: note,
  foreignCustomerVisits: yesNo,
  foreignCustomerVisitsNote: note,
  fairParticipation: yesNo,
  fairParticipationNote: note,
  foreignAdvertising: yesNo,
  foreignAdvertisingNote: note,
  exportProductTesting: yesNo,
  exportProductTestingNote: note,
  foreignFacilityPlan: yesNo,
  foreignFacilityPlanNote: note,
  carbonFootprintCalculated: yesNo,
  carbonFootprintCalculatedNote: note,

  // --- Kalite belgeleri ---
  qualityCertificates: z
    .array(qualityCertificate)
    .nullish()
    .transform((value) => Array.from(new Set(value ?? []))),

  // --- Belgeler ---
  hasCapacityReport: yesNo,
  capacityReportNote: note,
  capacityReportExpiresAt: optionalDate,
  hasIndustryRegistry: yesNo,
  industryRegistryNote: note,
  hasInvestmentIncentive: yesNo,
  investmentIncentiveNote: note,
  investmentIncentiveStartDate: optionalDate,
  investmentIncentiveEndDate: optionalDate,

  // --- İstihdam, uyum ve finans ---
  foreignEmployees: yesNo,
  foreignEmployeesNote: note,
  kvkCompliance: yesNo,
  kvkComplianceNote: note,
  annualRevenue: z
    .enum(["1-10M", "10-50M", "50-100M", "100-250M", "250M-1B", "1B+"], {
      error: "Ciro aralığı geçersiz. Lütfen listeden seçin.",
    })
    .nullish()
    .transform((value) => value ?? null),
  insuranceIncentive: yesNo,
  insuranceIncentiveNote: note,
  employmentSupport: yesNo,
  employmentSupportNote: note,

  // --- Firma profili ---
  departments: note,
  otherGovernmentSupports: note,
  competitiveAdvantages: note,
  targetMarkets: note,
  qualityControlTests: note,
  globalCompanyRelations: yesNo,
  globalCompanyRelationsNote: note,
  productionTechnologies: note,
  softwareUsed: note,
  externalTraining: yesNo,
  externalTrainingNote: note,
  otherQualityCertificates: note,
  companyOpinions: note,
  consultantOpinions: note,
}).superRefine((data, ctx) => {
  // Yatırım teşvik belgesi "Var" ise başlangıç ve bitiş tarihi zorunlu
  if (data.hasInvestmentIncentive === true) {
    if (!data.investmentIncentiveStartDate) {
      ctx.addIssue({
        code: "custom",
        path: ["investmentIncentiveStartDate"],
        message: "Yatırım başlangıç tarihi zorunludur.",
      });
    }
    if (!data.investmentIncentiveEndDate) {
      ctx.addIssue({
        code: "custom",
        path: ["investmentIncentiveEndDate"],
        message: "Yatırım bitiş tarihi zorunludur.",
      });
    }
  }
  // Yatırım bitiş tarihi başlangıçtan önce olamaz
  if (
    data.investmentIncentiveStartDate &&
    data.investmentIncentiveEndDate &&
    data.investmentIncentiveEndDate < data.investmentIncentiveStartDate
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["investmentIncentiveEndDate"],
      message: "Yatırım bitiş tarihi başlangıç tarihinden önce olamaz.",
    });
  }
});

export const createCheckupSchema = requestEnvelopeSchema(checkupBodySchema);

/** Form her kayıtta bütün olarak gönderilir (PUT) */
export const updateCheckupSchema = z.object({
  params: checkupIdParams,
  body: checkupBodySchema,
});

export const checkupIdSchema = z.object({
  params: checkupIdParams,
});

// ---------------------------------------------------------------
// Firma analiz raporu
// ---------------------------------------------------------------

export const checkupReportFileSchema = z.object({
  params: checkupIdParams.extend({
    fileId: z.coerce.number().int().positive("Geçersiz dosya numarası."),
  }),
});

export const approveCheckupReportSchema = z.object({
  params: checkupIdParams,
  body: z
    .object({
      fileId: z.number().int().positive("Geçersiz dosya numarası."),
    })
    .strict(),
});
