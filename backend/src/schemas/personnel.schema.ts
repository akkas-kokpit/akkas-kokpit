import { z } from "zod";

import { isValidPlate, normalizePlate } from "../utils/normalize-plate.js";

/*
 * NOT: Bu dosya, validate() middleware'inin { params, body } biçiminde
 * bir Zod şeması beklediği varsayımıyla yazıldı. user.schema.ts farklı
 * bir biçim kullanıyorsa aynı kalıba çevrilecek.
 */

/* ------------------------------ Ortak parçalar ------------------------------ */

const id = z.coerce.number().int().positive();

const userParams = z.object({ id });

/** Şahsi araç plakası: "34abc123" → "34 ABC 123"; "" → null */
const optionalPlate = z
    .string()
    .trim()
    .max(15, "Plaka en fazla 15 karakter olabilir.")
    .transform((v) => (v === "" ? null : normalizePlate(v)))
    .refine((v) => v === null || isValidPlate(v), "Plaka 34 ABC 123 biçiminde olmalı.")
    .nullable()
    .optional();

/** "" → null, boşluklar kırpılır */
const optionalText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .transform((v) => (v === "" ? null : v))
        .nullable()
        .optional();

const optionalDate = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalı.")
    .nullable()
    .optional();

const optionalBool = z.boolean().nullable().optional();

/** Mesai saati: "SS:DD" (00:00–23:59); boş metin = temizle */
const optionalShiftTime = z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v), {
        message: "Saat SS:DD biçiminde olmalı (örn. 08:30).",
    });

const optionalEmail = z
    .string()
    .trim()
    .max(254)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
        message: "Geçerli bir e-posta girin.",
    });

const optionalPhone = optionalText(30);

export const MAX_PERSONAL_EMAILS = 5;

/**
 * Şahsi e-postalar: tam liste gelir. Boş satırlar atılır, küçük harfe
 * çevrilir, tekrar edenler bir kez tutulur. Boş liste = hepsini sil.
 */
const personalEmailList = z
    .array(z.string().trim().max(254))
    .transform((list) => [
        ...new Set(list.filter(Boolean).map((v) => v.toLocaleLowerCase("tr-TR"))),
    ])
    .refine((list) => list.length <= MAX_PERSONAL_EMAILS, {
        message: `En fazla ${MAX_PERSONAL_EMAILS} şahsi e-posta eklenebilir.`,
    })
    .refine((list) => list.every((v) => /^[\x21-\x7E]+$/.test(v)), {
        message: "E-posta adresinde Türkçe karakter olamaz.",
    })
    .refine((list) => list.every((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)), {
        message: "Geçerli bir e-posta girin.",
    })
    .optional();

/** T.C. kimlik no: 11 hane + resmi kontrol hanesi algoritması */
function isValidTcNo(value: string): boolean {
    if (!/^[1-9]\d{10}$/.test(value)) return false;
    const d = value.split("").map(Number);
    const odd = d[0]! + d[2]! + d[4]! + d[6]! + d[8]!;
    const even = d[1]! + d[3]! + d[5]! + d[7]!;
    const d10 = (((odd * 7 - even) % 10) + 10) % 10;
    const d11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
    return d[9] === d10 && d[10] === d11;
}

/**
 * İsteğe bağlı telefon: boş = temizle. Doluysa 0 ile başlayan 11 hane
 * (cep veya sabit hat). Boşluklu yazım ("0 532 123 45 67") kabul edilir.
 */
const optionalTrPhone = z
    .string()
    .trim()
    .max(30)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || /^0\d{10}$/.test(v.replace(/\D/g, "")), {
        message: "Telefon 0 ile başlayan 11 haneli olmalı.",
    });

const optionalTcNo = z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || isValidTcNo(v), {
        message: "Geçerli bir T.C. kimlik numarası girin.",
    });

/** TR IBAN: TR + 24 hane, mod-97 kontrolü */
function isValidIban(value: string): boolean {
    if (!/^TR\d{24}$/.test(value)) return false;
    const rearranged = value.slice(4) + value.slice(0, 4);
    const numeric = rearranged.replace(/[A-Z]/g, (ch) =>
        String(ch.charCodeAt(0) - 55),
    );
    let remainder = 0;
    for (const digit of numeric) {
        remainder = (remainder * 10 + Number(digit)) % 97;
    }
    return remainder === 1;
}

const optionalIban = z
    .string()
    .transform((v) => v.replace(/\s+/g, "").toUpperCase())
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .refine((v) => v == null || isValidIban(v), {
        message: "Geçerli bir TR IBAN girin.",
    });

const gender = z.enum(["FEMALE", "MALE"]);
const maritalStatus = z.enum(["SINGLE", "MARRIED"]);
const employmentStatus = z.enum(["WORKING", "LEFT"]);
const workType = z.enum(["FULL_TIME", "PART_TIME", "CONSULTANT"]);
const workLocation = z.enum(["OFFICE", "REMOTE", "HYBRID", "FIELD"]);
const dependentRelation = z.enum(["SPOUSE", "CHILD", "MOTHER", "FATHER"]);

/* --------------------------------- Profil --------------------------------- */

export const profileUserIdSchema = z.object({ params: userParams });

export const updateProfileSchema = z.object({
    params: userParams,
    body: z
        .object({
            birthDate: optionalDate,
            gender: gender.nullable().optional(),
            companyId: id.nullable().optional(),
            jobTitleId: id.nullable().optional(),
            employmentStatus: employmentStatus.optional(),
            companyGmail: optionalEmail,
            extension: optionalText(20),

            maritalStatus: maritalStatus.nullable().optional(),
            personalEmails: personalEmailList,
            personalPhone: optionalPhone,
            personalVehiclePlate: optionalPlate,
            personalVehicleModel: optionalText(60),
            officialStartDate: optionalDate,
            leaveDate: optionalDate,
            leaveReason: optionalText(500),
            workType: workType.nullable().optional(),
            hasBes: optionalBool,
            hasIep: optionalBool,
            shiftName: optionalText(100),
            shiftStartTime: optionalShiftTime,
            shiftEndTime: optionalShiftTime,
            // Günlük net çalışma süresi (dakika): en fazla 24 saat
            shiftDailyMinutes: z.number().int().min(1).max(24 * 60).nullable().optional(),
            tcNo: optionalTcNo,
            iban: optionalIban,
            address: optionalText(500),
        })
        .strict(),
});

/* ----------------------------- Çalışma modeli ----------------------------- */
/* Ekip yöneticisi Ekibim ekranından belirler; kişi kartı formunda yok. */

export const updateWorkLocationSchema = z.object({
    params: userParams,
    body: z.object({ workLocation: workLocation.nullable() }).strict(),
});

/* ------------------------------ Gmail şifresi ----------------------------- */

export const setGmailPasswordSchema = z.object({
    params: userParams,
    body: z.object({ password: z.string().max(200).nullable() }).strict(),
});

/* ----------------------- Çoklu Gmail hesapları ----------------------- */

const gmailAccountParams = z.object({
    id,
    accountId: id,
});

const accountKind = z.enum(["GMAIL", "OUTLOOK"]);

const gmailAccountEmail = z
    .string()
    .trim()
    .min(1, "E-posta adresi zorunludur.")
    .max(254)
    .email("Geçerli bir e-posta adresi girin.");

const gmailAccountPassword = z
    .string()
    .min(1, "Şifre boş olamaz.")
    .max(200)
    .nullable();

export const createGmailAccountSchema = z.object({
    params: userParams,
    body: z.object({
        // Verilmezse Gmail (eski istemciler için)
        kind: accountKind.optional(),
        email: gmailAccountEmail,
        password: gmailAccountPassword.optional(),
    }).strict(),
});

export const updateGmailAccountSchema = z.object({
    params: gmailAccountParams,
    body: z.object({
        email: gmailAccountEmail.optional(),
        password: gmailAccountPassword.optional(),
    }).strict().refine(
        (value) => Object.keys(value).length > 0,
        "Güncellenecek en az bir alan girilmelidir.",
    ),
});

export const gmailAccountIdSchema = z.object({
    params: gmailAccountParams,
});
/* ----------------------------- Outlook şifresi ----------------------------- */

export const setOutlookPasswordSchema = z.object({
    params: userParams,
    body: z.object({
        password: z.string().min(1).max(200).nullable(),
    }).strict(),
});

/* ---------------------------------- Aile ---------------------------------- */

const dependentBody = z
    .object({
        relation: dependentRelation,
        // Boş kayıt oluşmasın: ad soyad zorunlu
        fullName: z.string().trim().min(1, "Ad soyad zorunlu.").max(150),
        tcNo: optionalTcNo,
        phone: optionalTrPhone,
        birthDate: optionalDate,
    })
    .strict();

const dependentParams = z.object({ id, dependentId: id });

export const createDependentSchema = z.object({
    params: userParams,
    body: dependentBody,
});

/** Gönderilmeyen alana dokunulmaz; eklendikten sonra 7 gün düzenlenebilir */
export const updateDependentSchema = z.object({
    params: dependentParams,
    body: dependentBody.partial(),
});

export const dependentIdSchema = z.object({ params: dependentParams });

/* ------------------------------- Acil durum ------------------------------- */

const contactBody = z
    .object({
        fullName: z.string().trim().min(1, "Ad soyad zorunlu.").max(150),
        relationship: z.string().trim().min(1, "Yakınlık zorunlu.").max(50),
        // Kayıt sonradan düzeltilemediği için biçim burada da denetlenir
        phone: z
            .string()
            .trim()
            .min(1, "Telefon zorunlu.")
            .max(30)
            .refine((v) => /^0\d{10}$/.test(v.replace(/\D/g, "")), {
                message: "Telefon 0 ile başlayan 11 haneli olmalı.",
            }),
    })
    .strict();

export const createEmergencyContactSchema = z.object({
    params: userParams,
    body: contactBody,
});


const contactParams = z.object({ id, contactId: id });

/** Gönderilmeyen alana dokunulmaz; eklendikten sonra 7 gün düzenlenebilir */
export const updateEmergencyContactSchema = z.object({
    params: contactParams,
    body: contactBody.partial(),
});

export const contactIdSchema = z.object({ params: contactParams });

/* -------------------------------- Evraklar -------------------------------- */
/* Yüklemedeki form alanları (tür, ad, tarih) dosyayla birlikte geldiği için   */
/* serviste doğrulanır; hata olursa diske yazılan dosya da orada silinir.      */

const documentParams = z.object({ id, documentId: id });

export const documentIdSchema = z.object({ params: documentParams });

/* ------------------------------ Firma / unvan ----------------------------- */

export const createCompanySchema = z.object({
    body: z
        .object({ name: z.string().trim().min(1, "Firma adı zorunlu.").max(150) })
        .strict(),
});

export const createJobTitleSchema = z.object({
    body: z
        .object({
            nameTr: z.string().trim().min(1, "Unvan zorunlu.").max(150),
            nameEn: optionalText(150),
        })
        .strict(),
});

/* ----------------------------- Mail İmzaları ----------------------------- */

/** Yanlış yazılmış unvanı düzeltme (İngilizcesi boş bırakılabilir) */
export const updateJobTitleSchema = z.object({
    params: z.object({ titleId: id }),
    body: createJobTitleSchema.shape.body,
});

/** Mail İmzaları sayfasından eksik bilgileri doldurma: unvan ve şirket cebi */
export const updateSignatureSchema = z.object({
    params: userParams,
    body: z
        .object({
            jobTitleId: id.optional(),
            phone: z
                .string()
                .trim()
                .min(1, "Şirket cep boş olamaz.")
                .max(20, "Telefon en fazla 20 karakter olabilir.")
                .regex(
                    /^[0-9+()\s-]*$/,
                    "Telefon sadece rakam, boşluk ve + ( ) - içerebilir.",
                )
                .refine((v) => {
                    let d = v.replace(/\D/g, "");
                    if (d.startsWith("90") && d.length > 11) d = d.slice(2);
                    return /^0?5\d{9}$/.test(d);
                }, "Cep numarası 05 ile başlamalı ve 11 haneli olmalı.")
                .optional(),
            /** Numara başkasının şirket cebiyse de kaydet (ortak hat) */
            allowSharedPhone: z.boolean().optional(),
        })
        .refine(
            (data) => data.jobTitleId !== undefined || data.phone !== undefined,
            "Değiştirilecek bir alan gönderilmelidir.",
        ),
});
