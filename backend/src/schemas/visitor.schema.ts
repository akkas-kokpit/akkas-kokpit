import { z } from "zod";

import {
    formatPhone,
    validateBadgeNo,
    validateCompany,
    validateNote,
    validatePersonName,
    validatePhone,
} from "../utils/visitor-validation.js";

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

/** Ortak kuralı (null: geçerli, metin: hata) Zod'a bağlar. Kurallar frontend ile aynı dosyadan gelir. */
const rule =
    (fn: (value: string) => string | null) =>
        (value: string, ctx: z.RefinementCtx) => {
            const message = fn(value);
            if (message) ctx.addIssue({ code: "custom", message });
        };

const optionalText = (
    max: number,
    label: string,
    check?: (value: string) => string | null,
) => {
    const base = z.string().trim().max(max, `${label} en fazla ${max} karakter olabilir.`);
    return (check ? base.superRefine(rule(check)) : base).nullable().optional();
};

const visitorName = z
    .string({ error: "Ziyaretçinin adını yazın." })
    .trim()
    .max(120, "Ad soyad en fazla 120 karakter olabilir.")
    .superRefine(rule(validatePersonName));

const companions = z
    .array(
        z
            .string({ error: "Yanındaki kişinin adını yazın." })
            .trim()
            .max(120, "Ad soyad en fazla 120 karakter olabilir.")
            .superRefine(rule((value) => (validatePersonName(value) ? "Yanındaki kişinin adını doğru yazın." : null))),
        { error: "Yanındakiler listesi geçersiz." },
    )
    .max(50, "En fazla 50 kişi eklenebilir.");

/** Zorunlu; "0 532 123 45 67" / "+49301234567" biçimine çevrilir */
const phone = z
    .string({ error: "Telefon numarasını yazın." })
    .trim()
    .max(30, "Telefon en fazla 30 karakter olabilir.")
    .superRefine(rule(validatePhone))
    .transform((value) => formatPhone(value));

/** Kart no büyük harfe çevrilip kontrol edilir ("a7" → "A7") */
const badgeNo = z
    .string()
    .trim()
    .transform((value) => value.toLocaleUpperCase("tr-TR"))
    .superRefine(rule(validateBadgeNo))
    .nullable()
    .optional();

/** Yeni kayıtta beklenen zaman: en fazla 15 dk geçmiş, en fazla 90 gün ileri */
const EXPECTED_PAST_TOLERANCE_MS = 15 * 60 * 1000;
const EXPECTED_MAX_AHEAD_MS = 91 * 24 * 60 * 60 * 1000; // 90 gün + gün sonu payı

const futureDateTime = dateTime.superRefine((value, ctx) => {
    const at = Date.parse(value);
    const now = Date.now();
    if (at < now - EXPECTED_PAST_TOLERANCE_MS) {
        ctx.addIssue({ code: "custom", message: "Geçmiş bir zaman seçilemez." });
    } else if (at > now + EXPECTED_MAX_AHEAD_MS) {
        ctx.addIssue({ code: "custom", message: "En fazla 90 gün sonrası için ön kayıt yapılabilir." });
    }
});

const visitFields = {
    visitorName,
    company: optionalText(150, "Firma", validateCompany),
    phone,
    companions: companions.optional(),
    purposeId: id("Ziyaret amacını seçin."),
    locationId: id("Lokasyonu seçin."),
    roomId: id("Geçersiz toplantı yeri.").nullable().optional(),
    expectedEndAt: dateTime.nullable().optional(),
    note: optionalText(500, "Not", validateNote),
};

const visitParams = z.object({ id: id("Geçersiz ziyaret numarası.") });

/* ---------- Resepsiyon ---------- */

export const createVisitSchema = z.object({
    body: z
        .object({
            ...visitFields,
            hostId: id("Ziyaret edilen kişiyi seçin."),
            expectedAt: futureDateTime.nullable().optional(),
            badgeNo,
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
            phone: visitFields.phone.optional(),
            companions: companions.optional(),
            hostId: id("Ziyaret edilen kişiyi seçin.").optional(),
            purposeId: id("Ziyaret amacını seçin.").optional(),
            locationId: id("Lokasyonu seçin.").optional(),
            roomId: visitFields.roomId,
            // Düzenlemede geçmiş kontrolü yok: geç kalan ziyaretçinin kaydı kilitlenmesin
            // Düzenlemede geçmiş kontrolü yok: geç kalan ziyaretçinin kaydı kilitlenmesin
            expectedAt: dateTime.nullable().optional(),
            expectedEndAt: dateTime.nullable().optional(),
            badgeNo,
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
            badgeNo,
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

export const roomBookingsSchema = z.object({
    query: z.object({
        date: dateOnly,
        locationId: id("Geçersiz lokasyon.").optional(),
    }),
});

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
            expectedAt: futureDateTime,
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