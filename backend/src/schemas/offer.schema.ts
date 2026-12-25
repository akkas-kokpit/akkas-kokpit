import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

const id = (label: string) => z.coerce.number().int().positive(`Geçersiz ${label} numarası.`);

const date = (label: string) =>
  z.string().trim().refine(isValidDateString, `${label} geçerli bir tarih olmalıdır.`);

const text = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} zorunludur.`)
    .max(max, `${label} en fazla ${max} karakter olabilir.`);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `En fazla ${max} karakter olabilir.`)
    .nullable()
    .default(null)
    .transform((value) => (value ? value : null));

const price = z.coerce
  .number({ message: "Fiyat bir sayı olmalıdır." })
  .int("Fiyat tam sayı (TL) olmalıdır.")
  .positive("Fiyat 0'dan büyük olmalıdır.")
  .max(999_999_999, "Fiyat çok büyük.");

const priceUnit = z.enum(["MONTHLY", "ONE_TIME"], { message: "Geçersiz fiyat türü." });

/** Teklif no: boş bırakılırsa sıradaki numara verilir */
const number = z
  .string()
  .trim()
  .max(40, "Teklif no en fazla 40 karakter olabilir.")
  .regex(/^[0-9A-Za-zÇĞİÖŞÜçğıöşü\-_/.]*$/, "Teklif no'da boşluk ve özel karakter olamaz.")
  .nullable()
  .default(null)
  .transform((value) => (value ? value.toLocaleUpperCase("tr-TR") : null));

const email = z.string().trim().email("Geçersiz e-posta adresi.");

/** Şablona göre sorulan ek bilgiler (OSGB); ayrıntılı kontrol serviste yapılır */
const details = z
  .object({
    // per_person: kişi aralığı + ilave kişi; unit: kişi başı; fixed: sabit
    pricing: z.enum(["per_person", "unit", "fixed"]).optional(),
    odeme_donemi: z.string().trim().max(20).nullable().optional(),
    tehlike_sinifi: z.string().trim().max(40).nullable().optional(),
    calisan_sayisi: z.number().int().nullable().optional(),
    kisi_araligi: z.string().trim().max(20).nullable().optional(),
    ilave_kisi_fiyati: z.number().int().nullable().optional(),
  })
  .optional();

export const offerIdSchema = z.object({
  params: z.object({ id: id("teklif") }),
});

/** Pasife alma gerekçeleri (ekrandaki listeyle aynı sırada) */
export const DEACTIVATION_REASONS = [
  "Hatalı oluşturuldu",
  "Deneme",
  "Müşteri vazgeçti",
  "Fiyat revize edildi (yeni teklif hazırlandı)",
  "Diğer",
] as const;

const deactivationFields = {
  reason: z.enum(DEACTIVATION_REASONS, { message: "Pasife alma gerekçesini seçin." }),
  note: optionalText(300),
};

const noteRequiredForOther = <T extends { reason: string; note: string | null }>(body: T) =>
  body.reason !== "Diğer" || Boolean(body.note);
const noteRequiredMessage = { message: "Gerekçeyi kısaca yazın.", path: ["note"] };

export const deactivateOfferSchema = z.object({
  params: z.object({ id: id("teklif") }),
  body: z.object(deactivationFields).refine(noteRequiredForOther, noteRequiredMessage),
});

/** Çoklu işlem: seçilen teklifler (bir seferde en fazla 50, tekrar edenler ayıklanır) */
const offerIds = z
  .array(id("teklif"))
  .min(1, "En az bir teklif seçin.")
  .max(50, "Bir seferde en fazla 50 teklif seçilebilir.")
  .transform((ids) => [...new Set(ids)]);

export const bulkDeactivateOffersSchema = z.object({
  body: z
    .object({ ids: offerIds, ...deactivationFields })
    .refine(noteRequiredForOther, noteRequiredMessage),
});

export const bulkReactivateOffersSchema = z.object({
  body: z.object({ ids: offerIds }),
});

export const nextNumberSchema = z.object({
  query: z.object({ areaId: id("alan") }),
});

const offerFields = {
  customerId: id("firma").nullable().default(null),
  customerName: text("Müşteri unvanı", 300),
  customerAddress: optionalText(500),
    // Görüşülen kişi ve iletişim bilgileri (isteğe bağlı; eski ekranlar göndermezse boş)
  contactName: optionalText(150),
  contactPhone: optionalText(40),
  contactEmail: z
    .string()
    .trim()
    .max(200, "En fazla 200 karakter olabilir.")
    .nullable()
    .default(null)
    .transform((value) => (value ? value : null))
    .refine((value) => value === null || email.safeParse(value).success, "Geçersiz e-posta adresi."),
  number,
  offerDate: date("Teklif tarihi"),
  price,
  salesVisitId: id("ziyaret").nullable().default(null),
  details,
};

export const createOfferSchema = z.object({
  body: z.object({ typeId: id("teklif türü"), ...offerFields }),
});

export const updateOfferSchema = z.object({
  params: z.object({ id: id("teklif") }),
  body: z.object(offerFields),
});

const documentKind = z.enum(["offer", "contract"], { message: "Geçersiz belge." });

export const offerFileSchema = z.object({
  params: z.object({
    id: id("teklif"),
    document: documentKind,
    format: z.enum(["docx", "pdf"], { message: "Geçersiz dosya türü." }),
  }),
});

/**
 * E-posta gönderim kaydı. E-postanın kendisi satışçının kendi e-posta
 * programından (açık olan hesabından) gider; burada sadece kayıt tutulur.
 */
export const emailOfferSchema = z.object({
  params: z.object({ id: id("teklif") }),
  body: z.object({
    document: documentKind.default("offer"),
    to: z.array(email).max(10, "En fazla 10 alıcı olabilir.").default([]),
    cc: z.array(email).max(10, "En fazla 10 adres olabilir.").default([]),
  }),
});

export const whatsappOfferSchema = z.object({
  params: z.object({ id: id("teklif") }),
  body: z.object({
    document: documentKind.default("offer"),
    phone: optionalText(30),
  }),
});

export const contractSchema = z.object({
  params: z.object({ id: id("teklif") }),
  body: z.object({
    kind: z.enum(["NEW_CUSTOMER", "EXISTING_CUSTOMER"], { message: "Sözleşme türünü seçin." }),
    customerName: text("Müşteri unvanı", 300),
    customerAddress: text("Müşteri adresi", 500),
    price,
    contractDate: date("Sözleşme tarihi"),
    details,
  }),
});

/* ---------- Teklif alanları (yönetim) ---------- */

const areaCode = z
  .string()
  .trim()
  .min(1, "Kod zorunludur.")
  .max(10, "Kod en fazla 10 karakter olabilir.")
  .regex(/^[A-Za-zÇĞİÖŞÜçğıöşü0-9]+$/, "Kod sadece harf ve rakam içerebilir.")
  .transform((value) => value.toLocaleUpperCase("tr-TR"));

const startNumber = z.coerce
  .number({ message: "Başlangıç numarası bir sayı olmalıdır." })
  .int("Başlangıç numarası tam sayı olmalıdır.")
  .min(1, "Başlangıç numarası 1 veya büyük olmalıdır.")
  .max(99_999_999, "Başlangıç numarası çok büyük.");

export const createAreaSchema = z.object({
  body: z.object({ name: text("Alan adı", 80), code: areaCode, startNumber }),
});

export const updateAreaSchema = z.object({
  params: z.object({ areaId: id("alan") }),
  body: z.object({
    name: text("Alan adı", 80).optional(),
    code: areaCode.optional(),
    startNumber: startNumber.optional(),
    isActive: z.boolean().optional(),
  }),
});

export const createTypeSchema = z.object({
  params: z.object({ areaId: id("alan") }),
  body: z.object({ name: text("Teklif türü adı", 120), priceUnit }),
});

export const updateTypeSchema = z.object({
  params: z.object({ typeId: id("teklif türü") }),
  body: z.object({
    name: text("Teklif türü adı", 120).optional(),
    priceUnit: priceUnit.optional(),
    isActive: z.boolean().optional(),
  }),
});

export const templateKind = z.enum(["OFFER", "CONTRACT_NEW", "CONTRACT_EXISTING", "EXTRA"], {
  message: "Geçersiz şablon türü.",
});

export const uploadTemplateSchema = z.object({
  params: z.object({ typeId: id("teklif türü"), kind: templateKind }),
});

/** Yükleme formundaki ad (sözleşme seçeneği / ek belge adı); dosyadan sonra okunur */
export const templateLabelSchema = z.object({
  label: z.string().trim().max(80, "Ad en fazla 80 karakter olabilir.").optional(),
});

export const offerExtraSchema = z.object({
  params: z.object({
    id: id("teklif"),
    templateId: id("belge"),
    format: z.enum(["docx", "pdf"], { message: "Geçersiz dosya türü." }),
  }),
});

export const templateIdSchema = z.object({
  params: z.object({ templateId: id("şablon") }),
});
