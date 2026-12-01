import { z } from "zod";

/*
 * Ziyaretçi takibi uçlarının istek kontrolleri. validate() middleware'i
 * { body, params, query } biçiminde şema bekler. Metinler serviste ayrıca kırpılır.
 */

const id = (message: string) =>
    z.coerce.number({ error: message }).int(message).positive(message);

const dateTime = z.iso.datetime({
    offset: true,
    error: "Geçerli bir tarih ve saat girin.",
});

const optionalText = (max: number, label: string) =>
    z
        .string()
        .trim()
        .max(max, `${label} en fazla ${max} karakter olabilir.`)
        .nullable()
        .optional();

const visitorName = z
    .string({ error: "Ziyaretçinin adını yazın." })
    .trim()
    .min(2, "Ziyaretçinin adını yazın.")
    .max(120, "Ad soyad en fazla 120 karakter olabilir.");

const companions = z
    .array(
        z
            .string({ error: "Yanındaki kişinin adını yazın." })
            .trim()
            .min(2, "Yanındaki kişinin adını yazın.")
            .max(120, "Ad soyad en fazla 120 karakter olabilir."),
        { error: "Yanındakiler listesi geçersiz." },
    )
    .max(50, "En fazla 50 kişi eklenebilir.");

const visitFields = {
    visitorName,
    company: optionalText(150, "Firma"),
    phone: optionalText(30, "Telefon"),
    companions: companions.optional(),
    purposeId: id("Ziyaret amacını seçin."),
    locationId: id("Lokasyonu seçin."),
    roomId: id("Geçersiz toplantı yeri.").nullable().optional(),
    note: optionalText(500, "Not"),
};

const visitParams = z.object({ id: id("Geçersiz ziyaret numarası.") });

/* ---------- Resepsiyon ---------- */

export const createVisitSchema = z.object({
    body: z
        .object({
            ...visitFields,
            hostId: id("Ziyaret edilen kişiyi seçin."),
            expectedAt: dateTime.nullable().optional(),
            badgeNo: optionalText(30, "Kart numarası"),
            noticeShown: z.boolean().optional(),
            checkInNow: z.boolean({ error: "Kayıt türü belirtilmeli." }),
        })
        .refine((data) => data.checkInNow || !!data.expectedAt, {
            message: "Ön kayıt için beklenen geliş zamanını girin.",
            path: ["expectedAt"],
        }),
});

export const updateVisitSchema = z.object({
    params: visitParams,
    body: z
        .object({
            visitorName: visitorName.optional(),
            company: visitFields.company,
            phone: visitFields.phone,
            companions: companions.optional(),
            hostId: id("Ziyaret edilen kişiyi seçin.").optional(),
            purposeId: id("Ziyaret amacını seçin.").optional(),
            locationId: id("Lokasyonu seçin.").optional(),
            roomId: visitFields.roomId,
            expectedAt: dateTime.nullable().optional(),
            badgeNo: optionalText(30, "Kart numarası"),
            note: visitFields.note,
            noticeShown: z.boolean().optional(),
        })
        .strict(),
});

export const checkInVisitSchema = z.object({
    params: visitParams,
    body: z
        .object({
            roomId: visitFields.roomId,
            badgeNo: optionalText(30, "Kart numarası"),
            noticeShown: z.boolean().optional(),
        })
        .strict()
        .optional()
        .default({}),
});

export const visitIdSchema = z.object({ params: visitParams });

const dateOnly = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.");

export const listVisitHistorySchema = z.object({
    query: z.object({
        from: dateOnly.optional(),
        to: dateOnly.optional(),
        q: z.string().trim().max(100).optional(),
    }),
});

/* ---------- Çalışan ---------- */

export const createMyVisitSchema = z.object({
    body: z
        .object({
            ...visitFields,
            expectedAt: dateTime,
        })
        .strict(),
});

/* ---------- Ayarlar ---------- */

const settingName = (label: string) =>
    z
        .string({ error: `${label} adını yazın.` })
        .trim()
        .min(1, `${label} adını yazın.`)
        .max(100, `${label} adı en fazla 100 karakter olabilir.`);

const sortOrder = z.coerce.number().int().min(0).max(10_000);

/** Otomatik çıkış saati "18:00"; null: otomatik çıkış kapalı */
const autoCheckoutTime = z
    .string({ error: "Otomatik çıkış saatini girin." })
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Otomatik çıkış saati SS:DD biçiminde olmalıdır.")
    .nullable()
    .optional();

export const createLocationSchema = z.object({
    body: z
        .object({
            name: settingName("Lokasyon"),
            sortOrder: sortOrder.optional(),
            autoCheckoutTime,
        })
        .strict(),
});

export const updateLocationSchema = z.object({
    params: visitParams,
    body: z
        .object({
            name: settingName("Lokasyon").optional(),
            isActive: z.boolean().optional(),
            sortOrder: sortOrder.optional(),
            autoCheckoutTime,
        })
        .strict(),
});

const capacity = z.coerce
    .number()
    .int("Kapasite tam sayı olmalıdır.")
    .min(1, "Kapasite en az 1 olmalıdır.")
    .max(1000, "Kapasite en fazla 1000 olabilir.")
    .nullable()
    .optional();

export const createRoomSchema = z.object({
    body: z
        .object({
            locationId: id("Lokasyonu seçin."),
            name: settingName("Toplantı yeri"),
            capacity,
            sortOrder: sortOrder.optional(),
        })
        .strict(),
});

export const updateRoomSchema = z.object({
    params: visitParams,
    body: z
        .object({
            name: settingName("Toplantı yeri").optional(),
            capacity,
            isActive: z.boolean().optional(),
            sortOrder: sortOrder.optional(),
        })
        .strict(),
});

export const createPurposeSchema = z.object({
    body: z
        .object({ name: settingName("Ziyaret amacı"), sortOrder: sortOrder.optional() })
        .strict(),
});

export const updatePurposeSchema = z.object({
    params: visitParams,
    body: z
        .object({
            name: settingName("Ziyaret amacı").optional(),
            isActive: z.boolean().optional(),
            sortOrder: sortOrder.optional(),
        })
        .strict(),
});