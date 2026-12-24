import { z } from "zod";

/*
 * Hukuk Takip uçlarının istek kontrolleri (isg-tracking.schema.ts ile aynı düzen).
 * Metinler serviste ayrıca kırpılır; burada sadece biçim ve uzunluk kontrolü var.
 */

export const LEGAL_CASE_TYPES = ["LAWSUIT", "ENFORCEMENT", "MEDIATION", "NOTICE"] as const;
export const LEGAL_CASE_STATUSES = [
    "PREPARATION",
    "PENDING",
    "DECIDED",
    "APPEAL",
    "CASSATION",
    "FINALIZED",
    "CLOSED",
] as const;
export const LEGAL_PARTY_ROLES = ["CLAIMANT", "DEFENDANT"] as const;
export const LEGAL_OUTCOMES = ["WON", "LOST", "PARTIAL", "SETTLED", "WITHDRAWN"] as const;
export const LEGAL_RISKS = ["LOW", "MEDIUM", "HIGH"] as const;
export const LEGAL_EXPENSE_TYPES = ["FEE", "EXPERT", "ATTORNEY", "NOTIFICATION", "OTHER"] as const;
export const LEGAL_DOCUMENT_TYPES = [
    "PETITION",
    "DECISION",
    "MINUTES",
    "POWER_OF_ATTORNEY",
    "EXPERT_REPORT",
    "NOTICE",
    "OTHER",
] as const;

const id = z.coerce.number().int().positive();
const idParams = z.object({ id });

const dateString = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
    .refine((value) => {
        const date = new Date(`${value}T00:00:00.000Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }, "Geçerli bir tarih giriniz.");

const optionalText = (max: number) => z.string().max(max).nullable().optional();
const requiredText = (max: number, message: string) => z.string().trim().min(1, message).max(max);

/** Decimal(14,2) sınırı */
const money = z
    .number()
    .min(0, "Tutar eksi olamaz.")
    .max(999_999_999_999, "Tutar çok büyük.")
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-3, "Tutar en fazla iki ondalık olabilir.");

export const legalIdSchema = z.object({ params: idParams });

/* --------------------------------- Firmalar -------------------------------- */

export const createLegalCompanySchema = z.object({
    body: z
        .object({
            name: requiredText(200, "Firma adı zorunludur."),
            parentId: id.nullable().optional(),
        })
        .strict(),
});

export const updateLegalCompanySchema = z.object({
    params: idParams,
    body: z
        .object({
            name: requiredText(200, "Firma adı boş bırakılamaz.").optional(),
            parentId: id.nullable().optional(),
        })
        .strict(),
});

/* --------------------------------- Avukatlar ------------------------------- */

const email = z.union([z.literal(""), z.email("Geçerli bir e-posta giriniz.").max(200)]).nullable().optional();

const lawyerFields = {
    /** Boş liste = bütün firmalar */
    companyIds: z.array(id).max(500).optional(),
    barNo: optionalText(50),
    powerOfAttorneyEnd: dateString.nullable().optional(),
    /** Yalnızca dışarıdan avukatta kullanılır */
    phone: optionalText(50),
    email,
};

export const createLegalLawyerSchema = z.object({
    body: z
        .object({
            userId: id.optional(),
            name: z.string().trim().min(1, "Avukat ya da büro adı zorunludur.").max(200).optional(),
            ...lawyerFields,
        })
        .strict()
        .refine((body) => (body.userId === undefined) !== (body.name === undefined), {
            message: "Kokpit'ten bir kişi seçin ya da avukat / büro adı yazın.",
            path: ["name"],
        }),
});

export const updateLegalLawyerSchema = z.object({
    params: idParams,
    body: z
        .object({
            name: requiredText(200, "Avukat ya da büro adı boş bırakılamaz.").optional(),
            isActive: z.boolean().optional(),
            ...lawyerFields,
        })
        .strict(),
});

/* ---------------------------------- Davalar -------------------------------- */

const caseFields = {
    lawyerId: id.nullable().optional(),
    court: optionalText(200),
    fileNo: optionalText(100),
    decisionNo: optionalText(100),
    partyRole: z.enum(LEGAL_PARTY_ROLES).nullable().optional(),
    counterparty: optionalText(300),
    counterpartyLawyer: optionalText(200),
    openedAt: dateString.nullable().optional(),
    amount: money.nullable().optional(),
    risk: z.enum(LEGAL_RISKS).nullable().optional(),
    outcome: z.enum(LEGAL_OUTCOMES).nullable().optional(),
    description: optionalText(5000),
};

const caseType = z.enum(LEGAL_CASE_TYPES, { message: "Tür seçiniz." });
const caseStatus = z.enum(LEGAL_CASE_STATUSES, { message: "Durum seçiniz." });

export const createLegalCaseSchema = z.object({
    body: z
        .object({
            companyId: id,
            type: caseType,
            status: caseStatus,
            subject: requiredText(300, "Konu zorunludur."),
            ...caseFields,
        })
        .strict(),
});

export const updateLegalCaseSchema = z.object({
    params: idParams,
    body: z
        .object({
            companyId: id.optional(),
            type: caseType.optional(),
            status: caseStatus.optional(),
            subject: requiredText(300, "Konu boş bırakılamaz.").optional(),
            ...caseFields,
        })
        .strict(),
});

/* ------------------------------ Dava alt kayıtları ------------------------- */

const noteBody = z
    .object({ date: dateString, text: requiredText(5000, "Not boş bırakılamaz.") })
    .strict();

const hearingBody = z
    .object({
        date: dateString,
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saat SS:DD biçiminde olmalıdır.").nullable().optional(),
        room: optionalText(100),
        result: optionalText(5000),
    })
    .strict();

const deadlineBody = z
    .object({
        title: requiredText(200, "Yapılacak işlem zorunludur."),
        dueDate: dateString,
        isCompleted: z.boolean().optional(),
        note: optionalText(2000),
    })
    .strict();

const expenseBody = z
    .object({
        type: z.enum(LEGAL_EXPENSE_TYPES, { message: "Masraf türü seçiniz." }),
        date: dateString,
        amount: money.refine((value) => value > 0, "Tutar sıfırdan büyük olmalıdır."),
        isPaid: z.boolean().optional(),
        note: optionalText(2000),
    })
    .strict();

/** Ekleme: :id dava numarası. Güncelleme: :id kaydın numarası, bütün alanlar gönderilir. */
export const legalNoteSchema = z.object({ params: idParams, body: noteBody });
export const legalHearingSchema = z.object({ params: idParams, body: hearingBody });
export const legalDeadlineSchema = z.object({ params: idParams, body: deadlineBody });
export const legalExpenseSchema = z.object({ params: idParams, body: expenseBody });

/** Belge türü adreste: yetki ve parametre kontrolü dosya yüklenmeden önce yapılır */
export const uploadLegalDocumentSchema = z.object({
    params: z.object({ id, type: z.enum(LEGAL_DOCUMENT_TYPES) }),
});

/* ----------------------------------- Excel --------------------------------- */

/** Ekranda süzülmüş listedeki davalar, ekrandaki sırayla */
export const exportLegalCasesSchema = z.object({
    body: z.object({ ids: z.array(id).max(20_000) }).strict(),
});

export type LegalDocumentTypeValue = (typeof LEGAL_DOCUMENT_TYPES)[number];
export type CreateLegalCompanyInput = z.infer<typeof createLegalCompanySchema>["body"];
export type UpdateLegalCompanyInput = z.infer<typeof updateLegalCompanySchema>["body"];
export type CreateLegalLawyerInput = z.infer<typeof createLegalLawyerSchema>["body"];
export type UpdateLegalLawyerInput = z.infer<typeof updateLegalLawyerSchema>["body"];
export type CreateLegalCaseInput = z.infer<typeof createLegalCaseSchema>["body"];
export type UpdateLegalCaseInput = z.infer<typeof updateLegalCaseSchema>["body"];
export type LegalNoteInput = z.infer<typeof noteBody>;
export type LegalHearingInput = z.infer<typeof hearingBody>;
export type LegalDeadlineInput = z.infer<typeof deadlineBody>;
export type LegalExpenseInput = z.infer<typeof expenseBody>;
