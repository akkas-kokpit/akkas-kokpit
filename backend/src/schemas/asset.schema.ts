import { z } from "zod";

/*
 * Demirbaş (zimmet) uçlarının istek kontrolleri. validate() middleware'i
 * { params, body } biçiminde şema bekliyor (personnel.schema.ts ile aynı).
 * Metinler serviste ayrıca kırpılır; burada sadece biçim ve uzunluk kontrolü var.
 */

const id = z.coerce.number().int().positive();

const dateString = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
    .refine((value) => {
        const date = new Date(`${value}T00:00:00.000Z`);
        return (
            !Number.isNaN(date.getTime()) &&
            date.toISOString().slice(0, 10) === value
        );
    }, "Geçerli bir tarih giriniz.");

const optionalText = (max: number) => z.string().max(max).nullable().optional();

/* Telefon hattı: numara serviste 5XXXXXXXXX biçimine çevrilip kontrol edilir */
const phoneLineFields = {
    phoneNumber: optionalText(30),
    operatorId: id.nullable().optional(),
    operatorOther: optionalText(50),
};

const assetParams = z.object({ assetId: id });
const eventParams = z.object({ assetId: id, eventId: id });

/* ------------------------------ Kategoriler ------------------------------ */

export const createAssetCategorySchema = z.object({
    body: z
        .object({
            name: z.string().trim().min(1, "Kategori adı zorunludur.").max(100),
        })
        .strict(),
});

/* -------------------------------- Cihazlar ------------------------------- */

export const assetIdSchema = z.object({ params: assetParams });

// ← YENİ: kişi kartı (personelin zimmetleri)
export const personAssetsSchema = z.object({ params: z.object({ userId: id }) });

export const createAssetSchema = z.object({
    body: z
        .object({
            categoryId: id,
            brand: z.string().trim().min(1, "Marka zorunludur.").max(100),
            model: z.string().trim().min(1, "Model zorunludur.").max(150),
            serialNumber: optionalText(100),
            specifications: optionalText(2000),
            userId: id.nullable().optional(),
            assignedAt: dateString.nullable().optional(),
            note: optionalText(2000),
            replacesAssetId: id.nullable().optional(),
            ...phoneLineFields,
        })
        .strict(),
});

export const updateAssetSchema = z.object({
    params: assetParams,
    body: z
        .object({
            categoryId: id.optional(),
            brand: z.string().trim().min(1, "Marka boş bırakılamaz.").max(100).optional(),
            model: z.string().trim().min(1, "Model boş bırakılamaz.").max(150).optional(),
            serialNumber: optionalText(100),
            specifications: optionalText(2000),
            assignedAt: dateString.optional(),
            ...phoneLineFields,
        })
        .strict()
        .refine(
            (data) => Object.keys(data).length > 0,
            "Güncellenecek en az bir alan gönderilmelidir.",
        ),
});

/* ------------------------------- Hareketler ------------------------------ */

export const assignAssetSchema = z.object({
    params: assetParams,
    body: z
        .object({
            userId: id,
            date: dateString,
            note: optionalText(2000),
            replacesAssetId: id.nullable().optional(),
        })
        .strict(),
});

export const returnAssetSchema = z.object({
    params: assetParams,
    body: z
        .object({
            date: dateString,
            faulty: z.boolean(),
            note: optionalText(2000),
        })
        .strict(),
});

export const sendToServiceSchema = z.object({
    params: assetParams,
    body: z
        .object({
            date: dateString,
            vendor: z.string().trim().min(1, "Servis firması zorunludur.").max(150),
            expectedAt: dateString.nullable().optional(),
            ticketNo: optionalText(100),
            note: optionalText(2000),
        })
        .strict(),
});

export const returnFromServiceSchema = z.object({
    params: assetParams,
    body: z
        .object({
            date: dateString,
            fixed: z.boolean(),
            note: optionalText(2000),
        })
        .strict(),
});

// ← YENİ: imha
export const disposeAssetSchema = z.object({
    params: assetParams,
    body: z
        .object({
            date: dateString,
            reason: z.string().trim().min(1, "İmha sebebi zorunludur.").max(2000),
        })
        .strict(),
});

/* ------------------------------- Tutanaklar ------------------------------ */

export const assetEventReportSchema = z.object({ params: eventParams });