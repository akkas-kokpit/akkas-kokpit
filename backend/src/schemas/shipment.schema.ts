import { z } from "zod";

/*
 * Kargo takibi uçlarının istek kontrolleri. validate() middleware'i
 * { body, params, query } biçiminde şema bekler. Metinler serviste ayrıca kırpılır.
 */

const id = (message: string) =>
    z.coerce.number({ error: message }).int(message).positive(message);

const optionalId = (message: string) => id(message).nullable().optional();

const optionalText = (max: number, label: string) =>
    z
        .string()
        .trim()
        .max(max, `${label} en fazla ${max} karakter olabilir.`)
        .nullable()
        .optional();

const requiredText = (max: number, message: string, label: string) =>
    z
        .string({ error: message })
        .trim()
        .min(2, message)
        .max(max, `${label} en fazla ${max} karakter olabilir.`);

const pieces = z.coerce
    .number({ error: "Adet sayı olmalıdır." })
    .int("Adet tam sayı olmalıdır.")
    .min(1, "Adet en az 1 olmalıdır.")
    .max(999, "Adet en fazla 999 olabilir.");

const trackingNo = optionalText(60, "Takip numarası");

const shipmentParams = z.object({ id: id("Geçersiz kargo numarası.") });

const commonFields = {
    trackingNo,
    packageTypeId: id("Paket türünü seçin."),
    pieces: pieces.optional(),
    locationId: optionalId("Geçersiz lokasyon."),
    note: optionalText(500, "Not"),
};

const outgoingRecipient = {
    recipientName: requiredText(150, "Alıcının adını yazın.", "Alıcı"),
    recipientCompany: optionalText(150, "Alıcı firma"),
    recipientAddress: optionalText(500, "Adres"),
    recipientPhone: optionalText(30, "Telefon"),
};

/* ---------- Resepsiyon ---------- */

export const createIncomingSchema = z.object({
    body: z
        .object({
            ...commonFields,
            employeeId: id("Alıcı çalışanı seçin."),
            senderName: requiredText(150, "Göndereni yazın.", "Gönderen"),
            carrierId: optionalId("Geçersiz kargo firması."),
        })
        .strict(),
});

export const createOutgoingSchema = z.object({
    body: z
        .object({
            ...commonFields,
            ...outgoingRecipient,
            employeeId: optionalId("Geçersiz çalışan."),
            carrierId: optionalId("Geçersiz kargo firması."),
        })
        .strict(),
});

/* ---------- Çalışan: Kargolarım ---------- */

/** Çalışanın kendi giden kargosu: "kimin adına" her zaman kendisi, sunucuda yazılır */
export const createMyOutgoingSchema = z.object({
    body: z
        .object({
            ...commonFields,
            ...outgoingRecipient,
            carrierId: optionalId("Geçersiz kargo firması."),
        })
        .strict(),
});


export const updateShipmentSchema = z.object({
    params: shipmentParams,
    body: z
        .object({
            employeeId: optionalId("Geçersiz çalışan."),
            senderName: requiredText(150, "Göndereni yazın.", "Gönderen").optional(),
            recipientName: outgoingRecipient.recipientName.optional(),
            recipientCompany: outgoingRecipient.recipientCompany,
            recipientAddress: outgoingRecipient.recipientAddress,
            recipientPhone: outgoingRecipient.recipientPhone,
            carrierId: optionalId("Geçersiz kargo firması."),
            trackingNo,
            packageTypeId: id("Paket türünü seçin.").optional(),
            pieces: pieces.optional(),
            locationId: commonFields.locationId,
            note: commonFields.note,
        })
        .strict(),
});

export const deliverShipmentSchema = z.object({
    params: shipmentParams,
    body: z
        .object({ deliveredTo: optionalText(150, "Teslim alan") })
        .strict()
        .optional()
        .default({}),
});

export const forwardShipmentSchema = z.object({
    params: shipmentParams,
    body: z
        .object({
            closeNote: z
                .string({ error: "Nereye gönderildiğini yazın." })
                .trim()
                .min(2, "Nereye gönderildiğini yazın.")
                .max(300, "Not en fazla 300 karakter olabilir."),
        })
        .strict(),
});

export const closeShipmentSchema = z.object({
    params: shipmentParams,
    body: z
        .object({ closeNote: optionalText(300, "Not") })
        .strict()
        .optional()
        .default({}),
});

export const shipmentIdSchema = z.object({ params: shipmentParams });

const dateOnly = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.");

export const listShipmentHistorySchema = z.object({
    query: z.object({
        from: dateOnly.optional(),
        to: dateOnly.optional(),
        q: z.string().trim().max(100).optional(),
        direction: z.enum(["INCOMING", "OUTGOING"]).optional(),
    }),
});

/* ---------- Ayarlar ---------- */

const settingName = (label: string) =>
    z
        .string({ error: `${label} adını yazın.` })
        .trim()
        .min(1, `${label} adını yazın.`)
        .max(100, `${label} adı en fazla 100 karakter olabilir.`);

const sortOrder = z.coerce.number().int().min(0).max(10_000);

/** Takip sayfası adresi: http(s) ile başlar, {takipNo} yerine numara yazılır */
const trackingUrl = z
    .string()
    .trim()
    .max(300, "Adres en fazla 300 karakter olabilir.")
    .regex(/^https?:\/\/\S+$/i, "Adres http:// ya da https:// ile başlamalı, boşluk içermemeli.")
    .nullable()
    .optional();

export const createCarrierSchema = z.object({
    body: z
        .object({ name: settingName("Kargo firması"), trackingUrl, sortOrder: sortOrder.optional() })
        .strict(),
});

export const updateCarrierSchema = z.object({
    params: shipmentParams,
    body: z
        .object({
            name: settingName("Kargo firması").optional(),
            trackingUrl,
            isActive: z.boolean().optional(),
            sortOrder: sortOrder.optional(),
        })
        .strict(),
});

export const createPackageTypeSchema = z.object({
    body: z
        .object({
            name: settingName("Paket türü"),
            isOfficial: z.boolean().optional(),
            sortOrder: sortOrder.optional(),
        })
        .strict(),
});

export const updatePackageTypeSchema = z.object({
    params: shipmentParams,
    body: z
        .object({
            name: settingName("Paket türü").optional(),
            isOfficial: z.boolean().optional(),
            isActive: z.boolean().optional(),
            sortOrder: sortOrder.optional(),
        })
        .strict(),
});

export const updateGeneralSettingsSchema = z.object({
    body: z
        .object({
            reminderDays: z.coerce
                .number({ error: "Gün sayısını girin." })
                .int("Gün sayısı tam sayı olmalıdır.")
                .min(1, "En az 1 iş günü olmalıdır.")
                .max(30, "En fazla 30 iş günü olabilir."),
        })
        .strict(),
});