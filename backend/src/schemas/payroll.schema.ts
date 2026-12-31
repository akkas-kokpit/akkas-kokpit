import { z } from "zod";

import { hasPayrollParams } from "../constants/payroll-params.js";
import { isBelgeTuru, isKanun, SGK_SORTS } from "../constants/sgk-codes.js";
import { isValidDateString } from "../utils/istanbul-date.js";

/** Tutarlar metin olarak gelir ("34000.00"): kuruş kaybı olmasın diye */
const amount = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,12}(\.\d{1,2})?$/, `${label} geçerli bir tutar olmalıdır.`);

const year = z.coerce
  .number()
  .int()
  .refine((value) => hasPayrollParams(value), "Bu yılın bordro parametreleri tanımlı değil (Bordro → Personel Parametreleri).");

const date = (label: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} YYYY-AA-GG biçiminde olmalıdır.`)
    .refine(isValidDateString, `${label} geçerli bir tarih olmalıdır.`);

// ---------------------------------------------------------------------------
// Bordrolama
// ---------------------------------------------------------------------------

const month = z.coerce.number().int().min(1, "Geçersiz ay.").max(12, "Geçersiz ay.");
const id = z.coerce.number().int().positive("Geçersiz kayıt numarası.");
const dayCount = (label: string) =>
  z.coerce.number().min(0, `${label} negatif olamaz.`).max(31, `${label} 31'den büyük olamaz.`).multipleOf(0.5, `${label} yarım gün adımlarıyla girilir.`);
const wholeDays = (label: string) => z.coerce.number().int().min(0).max(31, `${label} 31'den büyük olamaz.`);
const minutes = z.coerce.number().int().min(0).max(31 * 24 * 60);
const optionalNote = z
  .string()
  .trim()
  .max(500, "Not en fazla 500 karakter olabilir.")
  .nullish()
  .transform((value) => value || null);

export const periodQuerySchema = z.object({
  query: z.object({ year, month }),
});

export const periodBodySchema = z.object({
  body: z.object({ year, month }),
});

export const generateTimesheetsSchema = z.object({
  body: z.object({ year, month, overwrite: z.boolean().default(false) }),
});

export const closePeriodSchema = z.object({
  body: z.object({ year, month, closed: z.boolean() }),
});

export const wageCardSchema = z.object({
  params: z.object({ userId: id }),
  body: z
    .object({
      paymentMethod: z.enum(["GROSS", "NET"]).default("GROSS"),
      monthlyGross: amount("Aylık brüt ücret"),
      monthlyNet: amount("Aylık net ücret").nullish().transform((v) => v ?? null),
      besEnrolled: z.boolean().default(false),
      disabilityDegree: z.coerce.number().int().min(0).max(3).default(0),
      treasuryDiscount: z.enum(["NONE", "STANDARD", "MANUFACTURING"]).default("STANDARD"),
      openingTaxBase: amount("Devreden matrah").default("0"),
      openingYear: z.coerce.number().int().min(2000).max(2100).nullish().transform((v) => v ?? null),
      openingMonth: z.coerce.number().int().min(1).max(12).nullish().transform((v) => v ?? null),
      /** Demo maaş: yalnız bilgi; Demo Maaş sayfasından girilir, gönderilmezse değişmez */
      demoSalary: z
        .union([amount("Demo maaş"), z.literal(""), z.null()])
        .optional()
        .transform((v) => (v === undefined ? undefined : v === "" || v === null ? null : v)),
      note: optionalNote,
      isActive: z.boolean().default(true),
      /** SGK kanun no; null = boş (hazine indiriminden), gönderilmezse değişmez */
      kanunNo: z
        .string()
        .trim()
        .nullish()
        .transform((v) => (v === undefined ? undefined : v || null))
        .refine((v) => v == null || isKanun(v), "Geçersiz kanun no."),
      /** Sigorta grubu (Personel Kartı ile aynı); gönderilmezse değişmez */
      insuranceGroup: z.enum(["SIGORTALI", "EMEKLI", "CIRAK", "STAJYER", "YABANCI", "KISMI"]).optional(),
    })
    .refine((body) => body.paymentMethod === "GROSS" || (body.monthlyNet && Number(body.monthlyNet) > 0), {
      message: "Net'ten brüte için aylık net ücreti yazın.",
      path: ["monthlyNet"],
    })
    .refine((body) => Number(body.openingTaxBase) === 0 || (body.openingYear && body.openingMonth), {
      message: "Devreden matrahın yılını ve ayını seçin.",
      path: ["openingMonth"],
    }),
});

const adjustmentLine = z.object({
  id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
  kind: z.enum(["GROSS_EARNING", "NET_EARNING", "NET_DEDUCTION"]),
  title: z.string().trim().min(1, "Kalem adı zorunludur.").max(80, "Kalem adı en fazla 80 karakter olabilir."),
  amount: amount("Tutar").refine((value) => Number(value) > 0, "Tutar sıfırdan büyük olmalıdır."),
  note: optionalNote,
  recurringId: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
});

export const timesheetUpdateSchema = z.object({
  params: z.object({ id }),
  body: z.object({
    wageAmount: amount("Maaş").optional(),
    paymentMethod: z.enum(["GROSS", "NET"]).optional(),
    workedDays: wholeDays("Çalışılan gün"),
    weekendDays: wholeDays("Hafta tatili"),
    holidayDays: wholeDays("Resmi tatil"),
    annualLeaveDays: dayCount("Yıllık izin"),
    paidLeaveDays: dayCount("Ücretli izin"),
    childCareLeaveDays: dayCount("Engelli çocuk izni").optional(),
    sickDays: dayCount("İstirahat"),
    unpaidLeaveDays: dayCount("Ücretsiz izin"),
    absentDays: dayCount("Devamsızlık"),
    outOfEmploymentDays: wholeDays("Kapsam dışı gün"),
    premiumDays: z.coerce.number().int().min(0).max(30, "Sigorta günü en çok 30 olabilir.").optional(),
    overtimeMinutes: minutes,
    overtime2Minutes: minutes.optional(),
    nightWorkMinutes: minutes.optional(),
    weekendWorkMinutes: minutes,
    holidayWorkDays: wholeDays("Resmi tatil mesaisi"),
    employerPaidSickDays: wholeDays("İşverenin ödeyeceği rapor günü").optional(),
    missingDayReason: z
      .string()
      .regex(/^\d{2}$/, "Eksik gün nedeni iki haneli SGK kodu olmalıdır.")
      .nullish()
      .transform((v) => v ?? null),
    shortWorkDays: wholeDays("Kısa çalışma günü").optional(),
    remoteWorkDays: wholeDays("Uzaktan çalışma günü").optional(),
    employerHealthInsurance: amount("İşveren sağlık sigortası").optional(),
    costCenter: z.string().trim().max(60).nullish().transform((v) => (v === undefined ? undefined : v || null)),
    projectCode: z.string().trim().max(60).nullish().transform((v) => (v === undefined ? undefined : v || null)),
    authCode: z.string().trim().max(60).nullish().transform((v) => (v === undefined ? undefined : v || null)),
    lateDeductionMinutes: minutes,
    note: optionalNote,
    adjustments: z.array(adjustmentLine).max(100).optional(),
  }),
});

export const timesheetCreateSchema = z.object({
  body: z.object({ year, month, userId: id }),
});

export const timesheetIdsSchema = z.object({
  body: z.object({ ids: z.array(id).min(1, "En az bir fiş seçin.").max(5000) }),
});

export const puantajListQuerySchema = z.object({
  query: z.object({
    year,
    month: z.coerce.number().int().min(1).max(12).optional(),
  }),
});

export const timesheetApprovalSchema = z.object({
  body: z.object({
    ids: z.array(id).min(1, "En az bir puantaj seçin.").max(2000),
    approved: z.boolean(),
  }),
});

export const adjustmentCreateSchema = z.object({
  body: z.object({
    year,
    month,
    userIds: z.array(id).min(1, "En az bir personel seçin.").max(2000),
    kind: z.enum(["GROSS_EARNING", "NET_EARNING", "NET_DEDUCTION"]),
    title: z.string().trim().min(1, "Kalem adı zorunludur.").max(80, "Kalem adı en fazla 80 karakter olabilir."),
    amount: amount("Tutar").refine((value) => Number(value) > 0, "Tutar sıfırdan büyük olmalıdır."),
    note: optionalNote,
  }),
});

export const idParamSchema = z.object({
  params: z.object({ id }),
});

// ---------------------------------------------------------------------------
// Toplu Puantaj Girişi
// ---------------------------------------------------------------------------

const dayDefault = z.object({
  mode: z.enum(["system", "value"]).default("system"),
  days: dayCount("Gün").default(0),
});
const optionalMinutes = minutes.nullish().transform((v) => v ?? null);
const linkText = z
  .string()
  .trim()
  .max(60, "En fazla 60 karakter olabilir.")
  .nullish()
  .transform((value) => value || null);

export const bulkCreateSchema = z.object({
  body: z.object({
    year,
    month,
    userIds: z.array(id).min(1, "En az bir personel seçin.").max(5000),
    overwrite: z.boolean().default(false),
    defaults: z.object({
      workedDays: dayDefault,
      weekendDays: dayDefault,
      holidayDays: dayDefault,
      annualLeaveDays: dayDefault,
      unpaidLeaveDays: dayDefault,
      sickDays: dayDefault,
      holidayWorkDays: z.coerce.number().int().min(0).max(31).nullish().transform((v) => v ?? null),
      weekendWorkMinutes: optionalMinutes,
      nightWorkMinutes: optionalMinutes,
      overtimeMinutes: optionalMinutes,
      overtime2Minutes: optionalMinutes,
      missingDayReason: z
        .string()
        .regex(/^\d{2}$/, "Eksik gün nedeni iki haneli SGK kodu olmalıdır.")
        .nullish()
        .transform((v) => v ?? null),
      premiumDays: z.coerce.number().int().min(0).max(30).nullish().transform((v) => v ?? null),
      shortWorkDays: wholeDays("Kısa çalışma günü").default(0),
      remoteWorkDays: wholeDays("Uzaktan çalışma günü").default(0),
      costCenter: linkText,
      projectCode: linkText,
      authCode: linkText,
      includeRecurring: z.boolean().default(true),
    }),
  }),
});

export const bulkDeleteSchema = z.object({
  body: z.object({
    year,
    month,
    userIds: z.array(id).min(1, "En az bir personel seçin.").max(5000),
  }),
});

// ---------------------------------------------------------------------------
// Personel Kartı
// ---------------------------------------------------------------------------

const text60 = z.string().trim().max(120, "En fazla 120 karakter olabilir.").nullish().transform((v) => v || null);
const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
  .refine(isValidDateString, "Geçerli bir tarih girin.")
  .nullish()
  .transform((v) => v || null);
const listItem = z.record(z.string(), z.string().max(200));

export const personnelCardSchema = z.object({
  params: z.object({ userId: id }),
  body: z.object({
    authCode: text60,
    departmentCode: text60,
    taxOffice: text60,
    taxNumber: z.string().trim().regex(/^\d{10,11}$/, "Vergi numarası 10 ya da 11 hane olmalıdır.").nullish().or(z.literal("")).transform((v) => v || null),
    profession: text60,
    sgkNumber: text60,
    insuranceGroup: z.enum(["SIGORTALI", "EMEKLI", "CIRAK", "STAJYER", "YABANCI", "KISMI"]).default("SIGORTALI"),
    entryBarcode: text60,
    exitBarcode: text60,
    exitReasonSgk: text60,
    exitReasonIskur: text60,
    school: text60,
    schoolDepartment: text60,
    graduationDate: optionalDate,
    groupCode: text60,
    specialCode: text60,
    accountCode: text60,
    agencyAccount: text60,
    kvkkConsent: z.boolean().default(false),
    militaryStatus: text60,
    educationLevel: text60,
    applyDisabilityDeduction: z.boolean().default(true),
    disabilityRate: z.number().int().min(0).max(100).nullish().transform((v) => v ?? null),
    disabilityReportDate: optionalDate,
    disabilityReportUntil: optionalDate,
    dependentDisabilityDegree: z.number().int().min(0).max(3).default(0),
    disabledChildCare: z.boolean().default(false),
    exConvict: z.boolean().default(false),
    terrorVictim: z.boolean().default(false),
    contractType: z.enum(["INDEFINITE", "FIXED"]).default("INDEFINITE"),
    contractEndDate: optionalDate,
    transferredFrom: text60,
    candidate: text60,
    seniorityDate: optionalDate,
    leaveSeniorityDate: optionalDate,
    roles: text60,
    position: text60,
    location: text60,
    fatherName: text60,
    motherName: text60,
    birthPlace: text60,
    nationality: text60,
    idSerialNo: text60,
    spouseWorking: z.boolean().default(false),
    childrenCount: z.coerce.number().int().min(0).max(20).default(0),
    kbs: listItem.nullish().transform((v) => v ?? null),
    education: z.array(listItem).max(30).default([]),
    experience: z.array(listItem).max(50).default([]),
  }),
});

const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Ay YYYY-AA biçiminde olmalıdır.");

export const recurringCreateSchema = z.object({
  params: z.object({ userId: id }),
  body: z
    .object({
      kind: z.enum(["GROSS_EARNING", "NET_EARNING", "NET_DEDUCTION"]),
      title: z.string().trim().min(1, "Kalem adı zorunludur.").max(80),
      amount: amount("Tutar").refine((value) => Number(value) > 0, "Tutar sıfırdan büyük olmalıdır."),
      fromMonth: monthKey,
      toMonth: monthKey.nullish().transform((v) => v ?? null),
      note: optionalNote,
    })
    .refine((body) => !body.toMonth || body.toMonth >= body.fromMonth, {
      message: "Bitiş ayı başlangıçtan önce olamaz.",
      path: ["toMonth"],
    }),
});

export const recurringDeleteSchema = z.object({
  params: z.object({ userId: id, id }),
});

export const userParamSchema = z.object({
  params: z.object({ userId: id }),
});

// ---------------------------------------------------------------------------
// Banka Maaş Ödeme Listesi
// ---------------------------------------------------------------------------

const code20 = z.string().trim().max(30, "En fazla 30 karakter olabilir.").nullish().transform((v) => v || null);

export const bankExportSchema = z.object({
  body: z.object({
    year,
    month,
    // "all" tüm personel, "none" firması girilmemiş, sayı: grup şirketi
    company: z.union([z.literal("all"), z.literal("none"), id]),
    paymentDate: date("Ödeme tarihi"),
    description: z.string().trim().min(1, "Açıklama girin (ör. ARALIK 2026 MAAS).").max(50, "Açıklama en fazla 50 karakter olabilir."),
    onlyReturned: z.boolean().default(false),
  }),
});

export const bankPaymentStatusSchema = z.object({
  body: z.object({
    year,
    month,
    slipIds: z.array(id).min(1, "Kişi seçin.").max(2000),
    status: z.enum(["SENT", "PAID", "RETURNED"]),
    note: z.string().trim().max(200).nullish().transform((v) => v || null),
  }),
});

// Ek Ödeme ve Kesinti Fişleri (DİA PER1300)
const fisCategory = z.enum(["EARNING", "DEDUCTION", "AID"]);
const fisBody = z
  .object({
    category: fisCategory,
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih geçersiz."),
    userId: id,
    code: z.string().trim().min(1, "Kazanç / kesinti / yardım türü seçin.").max(20),
    note: optionalNote,
    quantity: z.coerce.number().min(0, "Birim negatif olamaz.").max(9999).default(0),
    paymentUnit: z.enum(["AY", "GUN", "SAAT"]).default("AY"),
    amount: amount("Tutar"),
    isNet: z.boolean(),
    includeInPayroll: z.boolean().default(true),
  })
  .refine((v) => Number(v.amount) > 0 || (v.quantity > 0 && v.paymentUnit !== "AY"), {
    message: "Tutar girin (ya da Ödeme Türü Gün/Saat ile birim girin).",
    path: ["amount"],
  });

export const fisListQuerySchema = z.object({
  query: z.object({ year }),
});
export const fisCreateSchema = z.object({ body: fisBody });
export const fisUpdateSchema = z.object({ params: z.object({ id }), body: fisBody });
export const fisDeleteSchema = z.object({
  body: z.object({ ids: z.array(id).min(1, "Silinecek fişi seçin.").max(2000) }),
});
export const adjustmentTypeSchema = z.object({
  body: z.object({
    category: fisCategory,
    code: z.string().trim().min(1, "Kod zorunludur.").max(20, "Kod en fazla 20 karakter olabilir."),
    name: z.string().trim().min(1, "Açıklama zorunludur.").max(80, "Açıklama en fazla 80 karakter olabilir."),
    isNet: z.boolean(),
    isActive: z.boolean().default(true),
  }),
});
export const adjustmentTypeUpdateSchema = z.object({
  params: z.object({ id }),
  body: adjustmentTypeSchema.shape.body,
});

// Personel İcra/Nafaka Takibi (DİA PER1090)
const optionalText = (max: number) =>
  z.string().trim().max(max, `En fazla ${max} karakter olabilir.`).nullish().transform((v) => (v ? v : null));
const garnishmentBody = z.object({
  type: z.enum(["ICRA", "NAFAKA"]),
  isClosed: z.boolean().default(false),
  fileNo: z.string().trim().min(1, "Dosya no zorunludur.").max(40, "Dosya no en fazla 40 karakter olabilir."),
  sequence: z.coerce.number().int().min(1, "Sıra no en az 1 olmalıdır.").max(99),
  userId: id,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "İşlem tarihi geçersiz."),
  office: optionalText(120),
  bankName: optionalText(80),
  accountNo: optionalText(40),
  creditor: optionalText(120),
  iban: optionalText(40),
  note: optionalText(500),
  totalAmount: amount("Toplam tutar").refine((v) => Number(v) > 0, "Toplam tutar sıfırdan büyük olmalıdır."),
  previouslyPaid: amount("Önceki kesilen tutar"),
  monthlyAmount: amount("Aylık kesinti tutarı"),
  ratio: z.string().trim().max(10),
});
export const garnishmentListSchema = z.object({
  query: z.object({ status: z.enum(["active", "closed", "all"]).default("active") }),
});
export const garnishmentCreateSchema = z.object({ body: garnishmentBody });
export const garnishmentPaymentSchema = z.object({
  body: z.object({
    year,
    month,
    ids: z.array(id).min(1, "Listeye alınacak kesinti seçin.").max(1000),
    paymentDate: date("Ödeme tarihi"),
  }),
});
export const garnishmentNoticeSchema = z.object({
  body: z.object({
    year,
    month,
    ids: z.array(id).min(1, "Bildirim yazısı için kesinti seçin.").max(1000),
  }),
});
export const garnishmentUpdateSchema = z.object({ params: z.object({ id }), body: garnishmentBody });
export const garnishmentDeleteSchema = z.object({
  body: z.object({ ids: z.array(id).min(1, "Silinecek dosyayı seçin.").max(500) }),
});

// E-Bildirge Hazırlama
export const sgkScreenSchema = z.object({ query: z.object({ year, month }) });
export const sgkSchema = z.object({
  body: z.object({
    year,
    month,
    workplaceId: id.nullish().transform((v) => v ?? null),
    belgeTipi: z.enum(["ASIL", "EK", "IPTAL"]),
    sigortaGrubu: z.enum(["SIGORTALI", "EMEKLI", "CIRAK", "STAJYER", "YABANCI", "KISMI", "ALL"]),
    belgeTuru: z.string().refine(isBelgeTuru, "Belge türü geçersiz."),
    kanunNo: z.string().refine(isKanun, "Kanun no geçersiz."),
    useCard: z.boolean(),
    sort: z.enum(SGK_SORTS).default("sicil"),
  }),
});

// SGK işyerleri (E-Bildirge): sicil 21 + kontrol 2 + aracı 3 hane, adres en fazla 50 karakter (DİA'nın denetimi)
const digits = (label: string, count: number) =>
  z.string().trim().regex(new RegExp(`^\\d{${count}}$`), `${label} ${count} haneli rakam olmalıdır.`);
const sgkWorkplaceBody = z.object({
  companyId: id.nullish().transform((v) => v ?? null),
  name: z.string().trim().min(1, "Şube adı zorunludur.").max(60, "Şube adı en fazla 60 karakter olabilir.").transform((v) => v.toLocaleUpperCase("tr")),
  sicilNo: digits("İşyeri sicil no", 21),
  kontrolNo: digits("Kontrol no", 2),
  araciNo: digits("Aracı no", 3).default("000"),
  unvan: z.string().trim().min(1, "İşyeri ünvanı zorunludur.").max(100, "Ünvan en fazla 100 karakter olabilir."),
  adres: z.string().trim().min(1, "İşyeri adresi zorunludur.").max(50, "SGK belgesinde adres en fazla 50 karakter olabilir."),
  vergiNo: z.string().trim().regex(/^\d{10,11}$/, "Vergi no 10 ya da 11 hane olmalıdır.").nullish().or(z.literal("")).transform((v) => v || null),
  isActive: z.boolean().default(true),
});
export const sgkWorkplaceCreateSchema = z.object({ body: sgkWorkplaceBody });
export const sgkWorkplaceUpdateSchema = z.object({ params: z.object({ id }), body: sgkWorkplaceBody });
export const sgkWorkplaceDeleteSchema = z.object({ params: z.object({ id }) });

// Personel SGK Bilgileri (E-Bildirge): boş alan varsayılan kurala bırakılır
export const sgkPersonSchema = z.object({
  params: z.object({ userId: id }),
  body: z.object({
    workplaceId: id.nullish().transform((v) => v ?? null),
    belgeTuru: z.string().nullish().transform((v) => v || null).refine((v) => v === null || isBelgeTuru(v), "Belge türü geçersiz."),
    kanunNo: z.string().nullish().transform((v) => v || null).refine((v) => v === null || isKanun(v), "Kanun no geçersiz."),
    /** İŞKUR meslek kodu: 4 hane, nokta, 2 hane (ör. 7233.07) */
    professionCode: z
      .string()
      .trim()
      .regex(/^\d{4}\.\d{2}$/, "Meslek kodu İŞKUR biçiminde olmalıdır (ör. 7233.07).")
      .nullish()
      .or(z.literal(""))
      .transform((v) => v || null),
  }),
});

// Personel Parametreleri (DİA PER3000 / PER3001)
const dec = (label: string) => z.string().trim().regex(/^\d{1,12}(\.\d{1,8})?$/, `${label} geçerli bir sayı olmalı (ör. 33030.00).`);
const decOpt = (label: string) => dec(label).nullable();
const flag = z.boolean();
const parameterValues = z.object({
  dailyWorkHours: dec("Günlük çalışma saati"),
  monthDays: dec("Ay gün sayısı"),
  overtimeLimitHours: dec("Fazla mesai limiti"),
  hazardClass: dec("Firma tehlike derecesi"),
  minimumWageH1: dec("Asgari ücret (Ocak-Haziran)"),
  minimumWageH2: dec("Asgari ücret (Temmuz-Aralık)"),
  minimumWageUnder16: dec("16 yaşından küçükler için asgari ücret"),
  stampTaxRate: dec("Damga vergisi oranı"),
  employerPaidSickDays: dec("İşverenin ödeyeceği rapor günü"),
  sgkCeilingH1: dec("SSK tavan (Ocak-Haziran)"),
  severanceCeilingH1: dec("Kıdem tazminatı tavanı (Ocak-Haziran)"),
  holidayOvertimeFactor: dec("Resmi tatil mesaisi katsayısı"),
  weekendOvertimeFactor: dec("Hafta sonu mesaisi katsayısı"),
  nightOvertimeFactor: dec("Gece mesaisi katsayısı"),
  overtime1Factor: dec("Fazla mesai 1 katsayısı"),
  argeMinimumWageMultiple: dec("Arge brüt 7555 katı"),
  holidayOvertimeAddsToOvertime: flag,
  shortTermRateFromBranch: flag,
  sgkCeilingH2: dec("SSK tavan (Temmuz-Aralık)"),
  severanceCeilingH2: dec("Kıdem tazminatı tavanı (Temmuz-Aralık)"),
  besRate: dec("BES kesinti oranı"),
  yearlyOvertimeLimitHours: dec("Yıllık fazla mesai limiti"),
  overtimeBy4691: flag,
  overtime2Factor: dec("Fazla mesai 2 katsayısı"),
  weekendAddsToOvertime: flag,
  nightAddsToOvertime: flag,
  minimumWageExemptionByArgeDays: flag,
  treasuryDiscountRate: dec("Hazine indirimi"),
  treasuryDiscountRateManufacturing: dec("Hazine indirimi (imalat)"),
});
const parameterBody = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  companyId: z.coerce.number().int().positive().nullable(),
  workplaceId: z.coerce.number().int().positive().nullable(),
  department: z.string().trim().max(60).nullish().transform((v) => (v ? v : null)),
  description: z.string().trim().min(1, "Açıklama girin.").max(200),
  isActive: z.boolean(),
  values: parameterValues,
  incomeTax: z
    .array(z.object({ label: z.string().trim().max(40), from: dec("Alt sınır"), to: decOpt("Üst sınır"), rate: dec("Vergi oranı") }))
    .min(1, "Gelir vergisi dilimlerini girin.")
    .max(20),
  insurance: z
    .array(
      z.object({
        group: z.enum(["SIGORTA_YOK", "SIGORTALI", "EMEKLI", "STAJYER_CIRAK", "YABANCI", "DIGER"]),
        employeeUnemployment: decOpt("İşçi işsizlik"),
        employerUnemployment: decOpt("İşveren işsizlik"),
        shortTerm: decOpt("Kısa vadeli"),
        longTermEmployer: decOpt("Uzun vadeli (işveren)"),
        longTermEmployee: decOpt("Uzun vadeli (işçi)"),
        longTermState: decOpt("U.V.S.K devlet"),
        gssEmployer: decOpt("G.S.S (işveren)"),
        gssEmployee: decOpt("G.S.S (işçi)"),
        gssState: decOpt("G.S.S devlet"),
        stateIncentive: decOpt("Devlet teşvik"),
      }),
    )
    .max(10),
  notice: z
    .array(z.object({ fromMonth: z.coerce.number().int().min(0), toMonth: z.coerce.number().int().min(1), days: z.coerce.number().int().min(0).max(365) }))
    .min(1, "İhbar tazminat sürelerini girin.")
    .max(20),
  allowances: z.object({
    agiSelf: dec("AGİ kendisi"),
    agiSpouse: dec("AGİ eşi"),
    agiFirstTwoChildren: dec("AGİ ilk 2 çocuk"),
    agiThirdChild: dec("AGİ 3. çocuk"),
    agiFourthChild: dec("AGİ 4. çocuk"),
    disability1: dec("1. derece sakatlık indirimi"),
    disability2: dec("2. derece sakatlık indirimi"),
    disability3: dec("3. derece sakatlık indirimi"),
    educationAllowanceCeiling: dec("Eğitim tazminatı tavanı"),
    disabledQuotaPercent: dec("Engelli kontenjan oranı").default("3"),
    disabledQuotaThreshold: z.string().trim().regex(/^\d{1,6}$/, "Engelli kontenjan işçi sayısı tam sayı olmalı.").default("50"),
    disabledPenalty: dec("Engelli eksik idari para cezası").default("37748"),
  }),
  social: z.object({
    mealSgkDaily: dec("Yemek parası SSK muafiyeti"),
    mealGvDaily: dec("Yemek parası GV muafiyeti"),
    mealDvDaily: dec("Yemek parası DV muafiyeti"),
    kresGvMonthly: dec("Kreş yardımı GV muafiyeti").default("16515"),
    childSgkMonthly: dec("Çocuk zammı SSK muafiyeti"),
    childGvUnderSix: dec("Çocuk zammı GV muafiyeti (0-6 yaş)"),
    childGvMonthly: dec("Çocuk zammı GV muafiyeti"),
    familySgkMonthly: dec("Aile zammı SSK muafiyeti"),
    familyGvMonthly: dec("Aile zammı GV muafiyeti"),
    besGvPercent: dec("Bireysel emeklilik GV muafiyet oranı"),
    lifeInsuranceGvPercent: dec("Özel hayat sigortası GV muafiyet oranı"),
    healthInsuranceGvPercent: dec("Özel sağlık sigortası GV muafiyet oranı"),
    employerHealthInsuranceGvPercent: dec("İşveren özel sağlık sigortası GV muafiyet oranı"),
  }),
});
export const parameterListSchema = z.object({
  query: z.object({
    companyId: z.coerce.number().int().min(0).optional(),
    status: z.enum(["active", "passive", "all"]).default("active"),
    year: z.coerce.number().int().min(2000).max(2100).optional(),
  }),
});
export const parameterIdSchema = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) });
export const parameterCreateSchema = z.object({ body: parameterBody });
export const parameterUpdateSchema = z.object({ params: z.object({ id: z.coerce.number().int().positive() }), body: parameterBody });
export const parameterDeleteSchema = z.object({ body: z.object({ ids: z.array(id).min(1).max(100) }) });

// Kıdem, İhbar Tazminatı Fişleri (DİA PER1030 / PER1031)
const severanceDay = (label: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label} geçersiz.`);
const severanceAmount = (label: string) => z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, `${label} geçersiz.`);
const severanceCalc = z.object({
  startDate: severanceDay("İşe başlama tarihi"),
  endDate: severanceDay("İşten ayrılış tarihi"),
  monthlyGross: severanceAmount("Aylık brüt ücret"),
  currency: z.enum(["TL", "USD", "EUR", "GBP"]).default("TL"),
  exchangeRate: z.string().regex(/^\d{1,8}(\.\d{1,4})?$/, "Döviz kuru geçersiz.").default("1"),
  otherPayments: severanceAmount("Diğer ödemeler").default("0"),
  cumulativeTaxBase: severanceAmount("Kümülatif G.V. matrahı").default("0"),
  /** Çıkış ayında kalan asgari ücret GV / DV istisnası (Bilgileri Al getirir) */
  minWageIncomeTaxLeft: severanceAmount("Kalan asgari ücret GV istisnası").default("0"),
  minWageStampLeft: severanceAmount("Kalan asgari ücret DV istisnası").default("0"),
  unpaidLeaveDays: z.coerce.number().int().min(0).max(20000).default(0),
  extraDays: z.coerce.number().int().min(0).max(20000).default(0),
  includeNotice: z.boolean(),
  includeSeverance: z.boolean(),
  /** Hesaba esas ücret: ücret kartı ya da demo maaş (gerçek ücret); ikisinde de tamamı resmi fişte */
  wageSource: z.enum(["CARD", "DEMO"]).default("CARD"),
});
export const severancePreviewSchema = z.object({ body: severanceCalc.extend({ userId: z.coerce.number().int().positive().nullish() }) });
const severanceBody = severanceCalc.extend({
  userId: id,
  ledgerDate: severanceDay("Cari fiş tarihi").nullish().transform((v) => v ?? null),
  accountingDate: severanceDay("Muhasebeleştirme tarihi").nullish().transform((v) => v ?? null),
  muhsgkPeriod: z.enum(["EXIT", "LEDGER", "ACCOUNTING"]).default("EXIT"),
  includeInMuhsgk: z.boolean().default(true),
});
export const severanceListSchema = z.object({
  query: z.object({
    year: z.coerce.number().int().min(2000).max(2100),
    /** Yoksa tüm firmalar; 0 = firmasız */
    companyId: z.coerce.number().int().min(0).optional(),
  }),
});
export const severanceDefaultsSchema = z.object({
  params: z.object({ userId: z.coerce.number().int().positive() }),
  query: z.object({ endDate: severanceDay("İşten ayrılış tarihi").optional() }),
});
export const severanceCreateSchema = z.object({ body: severanceBody });
export const severanceUpdateSchema = z.object({ params: z.object({ id: z.coerce.number().int().positive() }), body: severanceBody });
export const severanceIdSchema = z.object({ params: z.object({ id: z.coerce.number().int().positive() }) });
export const severanceDeleteSchema = z.object({ body: z.object({ ids: z.array(id).min(1).max(500) }) });

// Personel Rapor Sorgulama (DİA PER6000)
const caseType = z.enum(["HASTALIK", "IS_KAZASI", "MESLEK_HASTALIGI", "ANALIK"]);
const isoDay = (label: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label} geçersiz.`);
const text = (max: number) => z.string().trim().max(max, `En fazla ${max} karakter olabilir.`).nullish().transform((v) => (v ? v : null));
export const reportListSchema = z.object({
  query: z.object({
    status: z.enum(["PENDING", "APPROVED", "CLOSED", "ALL"]).default("PENDING"),
    mode: z.enum(["DATE", "TRACKING", "ALL"]).default("DATE"),
    date: isoDay("Tarih").optional(),
    trackingNo: z.string().trim().max(40).optional(),
    caseType: z.union([caseType, z.literal("ALL")]).default("ALL"),
    /** 0 = firmasız */
    companyId: z.coerce.number().int().min(0).optional(),
    /** 0 = işyeri bulunamayanlar */
    workplaceId: z.coerce.number().int().min(0).optional(),
  }),
});
const reportBody = z.object({
  userId: id,
  caseType,
  trackingNo: text(40),
  reportNo: text(40),
  facility: text(160),
  treatment: z.enum(["AYAKTA", "YATARAK"]),
  startDate: isoDay("Başlangıç tarihi"),
  endDate: isoDay("Bitiş tarihi"),
  returnDate: isoDay("İşbaşı tarihi").nullish().transform((v) => v ?? null),
  note: text(500),
});
export const reportCreateSchema = z.object({ body: reportBody });
export const reportUpdateSchema = z.object({ params: z.object({ id }), body: reportBody });
export const reportIdsSchema = z.object({ body: z.object({ ids: z.array(id).min(1, "Rapor seçin.").max(500) }) });
export const reportApproveSchema = z.object({
  body: z.object({ ids: z.array(id).min(1, "Rapor seçin.").max(500), didNotWork: z.boolean() }),
});
export const reportFileSchema = z.object({ params: z.object({ id, fileId: id }) });

// E-Bildirge belge durumu
export const sgkDocumentStatusSchema = z.object({
  params: z.object({ id }),
  body: z.object({
    status: z.enum(["SAVED", "SUBMITTED", "ACCRUED"]),
    submittedAt: isoDay("Verildiği gün").nullish().transform((v) => v ?? null),
    accrualDate: isoDay("Tahakkuk günü").nullish().transform((v) => v ?? null),
    note: text(300),
  }),
});

export const employerContactSchema = z.object({
  body: z.object({
    contactName: text(120),
    phone: text(30),
    mobile: text(30),
    email: z.string().trim().email("E-posta geçersiz.").max(120).nullish().or(z.literal("")).transform((v) => (v ? v : null)),
    address: text(300),
  }),
});

export const slipDetailsSchema = z.object({
  body: z.object({ ids: z.array(id).min(1, "Bordro seçin.").max(1000) }),
});

export const paymentDateSchema = z.object({
  body: z.object({ year, month, paymentDate: date("Ödeme tarihi").nullable() }),
});

const digitsOnlyIban = (value: string | null) => (value ? value.replace(/\s+/g, "").toUpperCase() : null);
const digitsOnly = (value: string | null) => (value ? value.replace(/\s+/g, "") : null);
export const workplaceSchema = z.object({
  body: z.object({
    companyId: id.nullable(),
    tradeName: text(250),
    taxOffice: text(80),
    // Vergi kimlik no 10, şahıs işletmesinde TC kimlik no 11 hane
    taxNumber: text(20)
      .transform(digitsOnly)
      .refine((v) => v === null || /^\d{10,11}$/.test(v), "Vergi numarası 10 (ya da 11) haneli olmalıdır."),
    address: text(400),
    bankName: text(80),
    bankIban: text(40)
      .transform(digitsOnlyIban)
      .refine((v) => v === null || /^TR\d{24}$/.test(v), "Firma hesabı IBAN'ı TR ile başlayan 26 karakter olmalıdır."),
    // Banka maaş dosyası (Garanti BBVA): kurum kodu, şube kodu, hesap no (yalnız rakam)
    bankCorporateCode: text(20).refine((v) => v === null || /^\d{1,20}$/.test(v), "Kurum kodu yalnız rakam olmalıdır.").optional().transform((v) => v ?? null),
    bankBranchCode: text(10).refine((v) => v === null || /^\d{1,10}$/.test(v), "Şube kodu yalnız rakam olmalıdır.").optional().transform((v) => v ?? null),
    bankAccountNo: text(20).refine((v) => v === null || /^\d{1,20}$/.test(v), "Hesap no yalnız rakam olmalıdır.").optional().transform((v) => v ?? null),
  }),
});

// SGK Vizite bağlantısı (Rapor Sorgulama). Elle bağlanmada şifre saklanmaz; otomatik çekimde şifreli saklanır.
export const viziteConnectSchema = z.object({
  body: z.object({
    workplaceId: id,
    kullaniciAdi: z.string().trim().regex(/^\d{11}$/, "Vizite kullanıcı kodu 11 haneli olmalıdır (TC kimlik no)."),
    isyeriKodu: z.string().trim().regex(/^\d{1,4}$/, "Vizite işyeri kodu en fazla 4 haneli bir sayıdır."),
    sifre: z.string().min(1, "Web servis şifresini girin.").max(64),
  }),
});
export const viziteWorkplaceSchema = z.object({ body: z.object({ workplaceId: id }) });
export const viziteWorkplaceQuerySchema = z.object({ query: z.object({ workplaceId: z.coerce.number().int().positive() }) });
export const viziteFetchSchema = z.object({
  body: z.object({
    workplaceId: id,
    mode: z.enum(["DATE", "TC"]),
    date: isoDay("Tarih").optional(),
    tcNo: z.string().trim().regex(/^\d{11}$/, "TC kimlik no 11 haneli olmalıdır.").optional(),
  }),
});
export const viziteContactSchema = z.object({
  body: z.object({
    workplaceId: id,
    email: z.string().trim().email("Geçerli bir e-posta girin.").max(50),
    phone: z.string().trim().regex(/^5\d{9}$|^05\d{9}$/, "Cep telefonunu 05XXXXXXXXX biçiminde girin."),
  }),
});

const accountKey = z.enum([
  "GROSS_EXPENSE",
  "EMPLOYER_SGK_EXPENSE",
  "EMPLOYER_UNEMPLOYMENT_EXPENSE",
  "SGK_PAYABLE",
  "UNEMPLOYMENT_PAYABLE",
  "TREASURY_DISCOUNT",
  "INCENTIVE_DISCOUNT",
  "INCOME_TAX_PAYABLE",
  "STAMP_TAX_PAYABLE",
  "BES_PAYABLE",
  "GARNISHMENT_PAYABLE",
  "OTHER_DEDUCTIONS",
  "NET_PAYABLE",
  "ROUNDING",
  "SEVERANCE_EXPENSE",
  "NOTICE_EXPENSE",
  "SEVERANCE_PAYABLE",
]);

export const accountingAccountsSchema = z.object({
  body: z.object({
    accounts: z
      .array(
        z.object({
          key: accountKey,
          code: z.string().trim().min(1, "Hesap kodu boş olamaz.").max(40),
          name: z.string().trim().min(1, "Hesap adı boş olamaz.").max(120),
        }),
      )
      .min(1)
      .max(20),
  }),
});

export const accountingVoucherSchema = z.object({
  body: z.object({ year, month, markExported: z.boolean().default(false) }),
});

/** Demo Maaş sayfası: kişi başı demo maaş (boş = silinir) */
export const demoSalariesSchema = z.object({
  body: z.object({
    items: z
      .array(
        z.object({
          userId: id,
          demoSalary: z.union([amount("Demo maaş"), z.literal(""), z.null()]).transform((v) => (v === "" || v === null ? null : v)),
        }),
      )
      .max(5000),
  }),
});
