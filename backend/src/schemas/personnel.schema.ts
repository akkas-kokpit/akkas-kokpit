import { z } from "zod";

/*
 * NOT: Bu dosya, validate() middleware'inin { params, body } biçiminde
 * bir Zod şeması beklediği varsayımıyla yazıldı. user.schema.ts farklı
 * bir biçim kullanıyorsa aynı kalıba çevrilecek.
 */

/* ------------------------------ Ortak parçalar ------------------------------ */

const id = z.coerce.number().int().positive();

const userParams = z.object({ id });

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
const bloodType = z.enum([
    "A_POS",
    "A_NEG",
    "B_POS",
    "B_NEG",
    "AB_POS",
    "AB_NEG",
    "O_POS",
    "O_NEG",
]);
const dependentRelation = z.enum(["SPOUSE", "CHILD"]);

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

            maidenName: optionalText(100),
            maritalStatus: maritalStatus.nullable().optional(),
            bloodType: bloodType.nullable().optional(),
            personalEmail: optionalEmail,
            personalPhone: optionalPhone,
            actualStartDate: optionalDate,
            officialStartDate: optionalDate,
            leaveDate: optionalDate,
            leaveReason: optionalText(500),
            hasBes: optionalBool,
            hasIep: optionalBool,
            hasMesem: optionalBool,
            tcNo: optionalTcNo,
            iban: optionalIban,
            address: optionalText(500),
        })
        .strict(),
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

const gmailAccountEmail = z
    .string()
    .trim()
    .min(1, "Gmail adresi zorunludur.")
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
        fullName: optionalText(150),
        tcNo: optionalTcNo,
        birthDate: optionalDate,
    })
    .strict();

const dependentParams = z.object({ id, dependentId: id });

export const createDependentSchema = z.object({
    params: userParams,
    body: dependentBody,
});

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
        phone: z.string().trim().min(1, "Telefon zorunlu.").max(30),
    })
    .strict();

const contactParams = z.object({ id, contactId: id });

export const createEmergencyContactSchema = z.object({
    params: userParams,
    body: contactBody,
});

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


/* ------------------------- Zimmet Bilgileri ------------------------- */

const assetDateSchema = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
    .refine((value) => {
        const date = new Date(`${value}T00:00:00.000Z`);
        return (
            !Number.isNaN(date.getTime()) &&
            date.toISOString().slice(0, 10) === value
        );
    }, "Geçerli bir tarih giriniz.");

/** Prisma'daki AssetCategory enum'u ile aynı sırada */
export const ASSET_CATEGORIES = [
    "DESKTOP",
    "NOTEBOOK",
    "TABLET",
    "MONITOR",
    "PROJECTOR",
    "MOBILE_PHONE",
    "DESK_PHONE",
    "USB_DRIVE",
    "HEADSET",
    "OTHER",
] as const;

const assetFieldsSchema = z.object({
    category: z.enum(ASSET_CATEGORIES),
    /** "Diğer" seçildiğinde ne olduğu; zorunluluğu serviste kontrol edilir */
    categoryOther: z.string().trim().max(100).nullable().optional(),
    pcBrand: z.string().trim().min(1, "Marka zorunludur.").max(100),
    pcModel: z.string().trim().min(1, "Model zorunludur.").max(150),
    specifications: z.string().trim().max(2000).nullable().optional(),
    receivedAt: assetDateSchema,
    returnedAt: assetDateSchema.nullable().optional(),
    isChanged: z.boolean().optional(),
    hasFault: z.boolean().optional(),
    changeReason: z.string().trim().max(2000).nullable().optional(),
});

const assetUserParamsSchema = z.object({
    id: z.coerce.number().int().positive(),
});

const assetIdParamsSchema = assetUserParamsSchema.extend({
    assetId: z.coerce.number().int().positive(),
});

export const listPersonnelAssetsSchema = z.object({
    params: assetUserParamsSchema,
});

export const createPersonnelAssetSchema = z.object({
    params: assetUserParamsSchema,
    body: assetFieldsSchema.refine(
        (data) => !data.returnedAt || data.returnedAt >= data.receivedAt,
        {
            message: "Teslim veriş tarihi, teslim alış tarihinden önce olamaz.",
            path: ["returnedAt"],
        },
    ),
});

export const updatePersonnelAssetSchema = z.object({
    params: assetIdParamsSchema,
    body: assetFieldsSchema.partial().refine(
        (data) => Object.keys(data).length > 0,
        "Güncellenecek en az bir alan gönderilmelidir.",
    ),
});

// Zimmet tutanağı yükleme ve görüntüleme için parametre kontrolü
export const personnelAssetReportSchema = z.object({
    params: assetIdParamsSchema,
});