import { z } from "zod";

import { LEGAL_CASE_TYPES, LEGAL_DOCUMENT_TYPES } from "./legal.schema.js";

/* Hukuk Takip → Alacak Takibi uçlarının istek kontrolleri */

export const LEGAL_DEBT_STAGES = ["NOTICE", "MEDIATION", "ENFORCEMENT", "TRANSFERRED", "CLOSED"] as const;
export const LEGAL_DEBT_RESULTS = ["COLLECTED", "PARTIAL", "UNCOLLECTED", "DROPPED"] as const;
export const LEGAL_CUSTOMER_STATUSES = ["ACTIVE", "PASSIVE", "TERMINATED"] as const;
export const LEGAL_NOTICE_DELIVERIES = ["WAITING", "DELIVERED", "RETURNED"] as const;
export const LEGAL_PAYMENT_METHODS = ["CARD", "TRANSFER", "CHEQUE", "CASH", "OTHER"] as const;

const id = z.coerce.number().int().positive();
const params = z.object({ id });

const dateString = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
    .refine((value) => {
        const date = new Date(`${value}T00:00:00.000Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }, "Geçerli bir tarih giriniz.");

const text = (max: number) => z.string().max(max).nullable().optional();

const twoDecimals = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-3;
/** Decimal(14,2) sınırı; bakiye eksi olabilir (müşteri alacaklı) */
const signedMoney = z
    .number()
    .min(-999_999_999_999, "Tutar çok küçük.")
    .max(999_999_999_999, "Tutar çok büyük.")
    .refine(twoDecimals, "Tutar en fazla iki ondalık olabilir.");
const money = signedMoney.refine((value) => value >= 0, "Tutar eksi olamaz.");

/** Hukuki dosyaya aktarma kendi ucundan yapılır (transfer) */
const stage = z.enum(LEGAL_DEBT_STAGES, { message: "Aşama seçiniz." }).exclude(["TRANSFERRED"]);
const result = z.enum(LEGAL_DEBT_RESULTS, { message: "Sonuç seçiniz." });

const fields = {
    companyId: id,
    customerId: id.nullable().optional(),
    debtorName: z.string().trim().min(1, "Borçlu firma zorunludur.").max(300),
    lawyerId: id.nullable().optional(),
    collectorId: id.nullable().optional(),
    customerStatus: z.enum(LEGAL_CUSTOMER_STATUSES).nullable().optional(),
    noticeDelivery: z.enum(LEGAL_NOTICE_DELIVERIES).nullable().optional(),
    noticeDate: dateString.nullable().optional(),
    noticeSentAt: dateString.nullable().optional(),
    noticeDeliveredAt: dateString.nullable().optional(),
    noticeAmount: money.nullable().optional(),
    accelerationAmount: money.nullable().optional(),
    balance: signedMoney.nullable().optional(),
    contact: text(2000),
};

/** Aşama kaydının ortak alanları */
const stepFields = { date: dateString, fileNo: text(100), note: text(5000) };

export const legalDebtIdSchema = z.object({ params });

export const createLegalDebtSchema = z.object({
    body: z
        .object({ ...fields, stage: stage.exclude(["CLOSED"], { message: "Yeni kayıt kapalı açılamaz." }), ...stepFields })
        .strict(),
});

/** Aşama buradan değişmez; geçmişi kalsın diye ayrı uçtan (steps) */
export const updateLegalDebtSchema = z.object({ params, body: z.object(fields).strict() });

export const moveLegalDebtSchema = z.object({
    params,
    body: z
        .object({ stage, result: result.nullable().optional(), ...stepFields })
        .strict()
        .refine((body) => body.stage !== "CLOSED" || body.result, {
            message: "Kapatırken sonuç seçilmelidir.",
            path: ["result"],
        }),
});

/** İcradaki alacak Hukuki Dosyalar'a geçer */
export const transferLegalDebtSchema = z.object({
    params,
    body: z
        .object({
            ...stepFields,
            court: text(200),
            type: z.enum(LEGAL_CASE_TYPES, { message: "Dosya türü seçiniz." }),
            /** Aynı dosya zaten kayıtlıysa veriler ona eklenir */
            useExisting: z.boolean().optional(),
        })
        .strict(),
});

export const updateLegalDebtStepSchema = z.object({ params, body: z.object(stepFields).strict() });

const paymentBody = z
    .object({
        date: dateString,
        amount: money.refine((value) => value > 0, "Tutar sıfırdan büyük olmalıdır."),
        method: z.enum(LEGAL_PAYMENT_METHODS, { message: "Ödeme şekli seçiniz." }),
        note: text(2000),
        /** Yalnızca eklerken: güncel bakiyeden düşülsün */
        reduceBalance: z.boolean().optional(),
    })
    .strict();
export const legalDebtPaymentSchema = z.object({ params, body: paymentBody });

const noteBody = z
    .object({ date: dateString, text: z.string().trim().min(1, "Not boş bırakılamaz.").max(10_000) })
    .strict();
export const legalDebtNoteSchema = z.object({ params, body: noteBody });

export const uploadLegalDebtDocumentSchema = z.object({
    params: z.object({ id, type: z.enum(LEGAL_DOCUMENT_TYPES) }),
});

export const searchLegalDebtCustomersSchema = z.object({ query: z.object({ q: z.string().max(100) }) });

export const exportLegalDebtsSchema = z.object({
    body: z.object({ ids: z.array(id).max(20_000) }).strict(),
});

/** Excel ön izlemesinde onaylanan satırlar */
const importRow = z
    .object({
        stage,
        companyId: id,
        customerId: id.nullable(),
        debtorName: fields.debtorName,
        date: dateString.nullable(),
        noticeAmount: money.nullable(),
        balance: signedMoney.nullable(),
        contact: z.string().max(2000).nullable(),
        customerStatus: z.enum(LEGAL_CUSTOMER_STATUSES).nullable(),
        note: z.string().max(10_000).nullable(),
        noteDate: dateString,
        previousNotes: z.string().max(10_000).nullable(),
    })
    .strict();
export const importLegalDebtsSchema = z.object({
    body: z.object({ rows: z.array(importRow).min(1, "Yüklenecek satır seçilmedi.").max(500) }).strict(),
});

export type CreateLegalDebtInput = z.infer<typeof createLegalDebtSchema>["body"];
export type UpdateLegalDebtInput = z.infer<typeof updateLegalDebtSchema>["body"];
export type MoveLegalDebtInput = z.infer<typeof moveLegalDebtSchema>["body"];
export type TransferLegalDebtInput = z.infer<typeof transferLegalDebtSchema>["body"];
export type LegalDebtStepInput = z.infer<typeof updateLegalDebtStepSchema>["body"];
export type LegalDebtPaymentInput = z.infer<typeof paymentBody>;
export type LegalDebtNoteInput = z.infer<typeof noteBody>;
export type LegalDebtImportRow = z.infer<typeof importRow>;
