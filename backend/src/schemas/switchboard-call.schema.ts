import { z } from "zod";

/*
 * Santral aramaları uçlarının istek kontrolleri. validate() middleware'i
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

const outcome = z.enum(["CONNECTED", "CALLBACK", "HANDLED"], {
    error: "Aramanın sonucunu seçin.",
});

/** Aramanın geldiği an (ISO). Boşsa kayıt anı. */
const calledAt = z.iso
    .datetime({ offset: true, error: "Geçerli bir tarih ve saat girin." })
    .nullable()
    .optional();

const callParams = z.object({ id: id("Geçersiz arama numarası.") });

const fields = {
    calledAt,
    companyName: optionalText(150, "Firma"),
    customerId: optionalId("Geçersiz firma."),
    callerName: optionalText(120, "Arayan"),
    callerPhone: optionalText(30, "Telefon"),
    employeeId: optionalId("Geçersiz çalışan."),
    note: optionalText(1000, "Not"),
};

export const createSwitchboardCallSchema = z.object({
    body: z.object({ ...fields, outcome }).strict(),
});

export const updateSwitchboardCallSchema = z.object({
    params: callParams,
    body: z.object({ ...fields, outcome: outcome.optional() }).strict(),
});

export const switchboardCallIdSchema = z.object({ params: callParams });

export const callbackDoneSchema = z.object({
    params: callParams,
    body: z
        .object({ callbackNote: optionalText(500, "Not") })
        .strict()
        .optional()
        .default({}),
});

const dateOnly = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.");

export const listSwitchboardHistorySchema = z.object({
    query: z.object({
        from: dateOnly.optional(),
        to: dateOnly.optional(),
        q: z.string().trim().max(100).optional(),
        outcome: outcome.optional(),
        employeeId: z.coerce.number().int().positive().optional(),
    }),
});

export const knownCallersSchema = z.object({
    query: z.object({
        q: z.string().trim().max(60).optional(),
    }),
});