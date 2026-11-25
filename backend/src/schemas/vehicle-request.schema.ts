import { z } from "zod";

const dateTime = z.iso.datetime({
    offset: true,
    error: "Geçerli bir tarih ve saat girin.",
});

/** Tek talepte en fazla 31 günlük aralık istenebilir */
const MAX_RANGE_MS = 31 * 24 * 60 * 60 * 1000;

const requestIdParams = z.object({
    id: z.coerce.number().int().positive("Geçersiz talep numarası."),
});

export const createVehicleRequestSchema = z.object({
    body: z
        .object({
            startAt: dateTime,
            endAt: dateTime,
            destination: z
                .string({ error: "Gideceğin yeri yazmalısın." })
                .trim()
                .min(2, "Gideceğin yeri yazmalısın.")
                .max(200, "Gidilecek yer en fazla 200 karakter olabilir."),
            note: z
                .string()
                .trim()
                .max(500, "Açıklama en fazla 500 karakter olabilir.")
                .nullable()
                .optional(),
        })
        .refine((data) => new Date(data.endAt) > new Date(data.startAt), {
            message: "Bitiş zamanı başlangıçtan sonra olmalıdır.",
            path: ["endAt"],
        })
        .refine(
            (data) =>
                new Date(data.endAt).getTime() - new Date(data.startAt).getTime() <=
                MAX_RANGE_MS,
            {
                message: "Tek talepte en fazla 31 günlük araç istenebilir.",
                path: ["endAt"],
            },
        ),
});

export const listVehicleRequestsSchema = z.object({
    query: z.object({
        view: z
            .enum(["pending", "history"], { error: "Geçersiz liste türü." })
            .default("pending"),
    }),
});

export const vehicleRequestIdSchema = z.object({
    params: requestIdParams,
});

export const rejectVehicleRequestSchema = z.object({
    params: requestIdParams,
    body: z.object({
        reason: z
            .string({ error: "Red gerekçesi yazılmalıdır." })
            .trim()
            .min(3, "Red gerekçesi yazılmalıdır.")
            .max(300, "Red gerekçesi en fazla 300 karakter olabilir."),
    }),
});