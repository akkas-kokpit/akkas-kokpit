import { z } from "zod";

/*
 * İSG Takip uçlarının istek kontrolleri. validate() middleware'i
 * { params, body, query } biçiminde şema bekliyor (asset.schema.ts ile aynı).
 * Metinler serviste ayrıca kırpılır; burada sadece biçim ve uzunluk kontrolü var.
 */

const id = z.coerce.number().int().positive();

const dateString = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
    .refine((value) => {
        const date = new Date(`${value}T00:00:00.000Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }, "Geçerli bir tarih giriniz.");

const optionalText = (max: number) => z.string().max(max).nullable().optional();

/** Ay cinsinden süre: 1 ay – 50 yıl */
const months = z.coerce.number().int().min(1, "Süre en az 1 ay olmalıdır.").max(600);

const idParams = z.object({ id });

export const isgTrackingIdSchema = z.object({ params: idParams });

/* ------------------------------ Eğitim türleri ------------------------------ */

export const createIsgTrainingTypeSchema = z.object({
    body: z
        .object({
            name: z.string().trim().min(1, "Eğitim adı zorunludur.").max(150),
            validityMonths: months.nullable().optional(),
        })
        .strict(),
});

export const updateIsgTrainingTypeSchema = z.object({
    params: idParams,
    body: z
        .object({
            name: z.string().trim().min(1, "Eğitim adı boş bırakılamaz.").max(150).optional(),
            validityMonths: months.nullable().optional(),
            isActive: z.boolean().optional(),
        })
        .strict(),
});

/* -------------------------------- Eğitimler -------------------------------- */

const trainingFields = {
    trainingDate: dateString,
    /** Gönderilmezse eğitim türünün süresinden hesaplanır; null = süresiz */
    validUntil: dateString.nullable().optional(),
    provider: optionalText(200),
    note: optionalText(2000),
};

export const createIsgTrainingSchema = z.object({
    body: z
        .object({
            userId: id,
            trainingTypeId: id,
            ...trainingFields,
        })
        .strict(),
});

export const updateIsgTrainingSchema = z.object({
    params: idParams,
    body: z
        .object({
            userId: id.optional(),
            trainingTypeId: id.optional(),
            ...trainingFields,
            trainingDate: dateString.optional(),
        })
        .strict(),
});

/* -------------------------------- Makineler -------------------------------- */

const machineFields = {
    brand: optionalText(100),
    model: optionalText(150),
    serialNumber: optionalText(100),
    location: optionalText(200),
    supplier: optionalText(200),
    purchaseDate: dateString.nullable().optional(),
    /** Garanti süresi (ay). Bitiş tarihi satın alma tarihinden hesaplanır. */
    warrantyMonths: months.nullable().optional(),
    requiresCalibration: z.boolean().optional(),
    requiresPeriodicControl: z.boolean().optional(),
    note: optionalText(2000),
};

export const createIsgMachineSchema = z.object({
    body: z
        .object({
            name: z.string().trim().min(1, "Makine adı zorunludur.").max(150),
            ...machineFields,
        })
        .strict(),
});

export const updateIsgMachineSchema = z.object({
    params: idParams,
    body: z
        .object({
            name: z.string().trim().min(1, "Makine adı boş bırakılamaz.").max(150).optional(),
            ...machineFields,
            isActive: z.boolean().optional(),
        })
        .strict(),
});

/* ---------------------------------- Bakım ---------------------------------- */

/** Periyodik kontrol bakım tipi değil; aşağıda ayrı uçları var */
const maintenanceType = z.enum(["MONTHLY", "ANNUAL", "BREAKDOWN"], {
    message: "Bakım tipi seçiniz.",
});

export const createIsgMaintenanceSchema = z.object({
    params: idParams,
    body: z
        .object({
            type: maintenanceType,
            maintenanceDate: dateString,
            nextDate: dateString.nullable().optional(),
            performedBy: optionalText(200),
            note: optionalText(2000),
        })
        .strict(),
});

export const updateIsgMaintenanceSchema = z.object({
    params: idParams,
    body: z
        .object({
            type: maintenanceType.optional(),
            maintenanceDate: dateString.optional(),
            nextDate: dateString.nullable().optional(),
            performedBy: optionalText(200),
            note: optionalText(2000),
        })
        .strict(),
});

/* ------------------------------- Kalibrasyon ------------------------------- */

const calibrationResult = z.enum(["PASSED", "FAILED"], { message: "Sonuç seçiniz." });

export const createIsgCalibrationSchema = z.object({
    params: idParams,
    body: z
        .object({
            calibrationDate: dateString,
            result: calibrationResult,
            nextDate: dateString.nullable().optional(),
            performedBy: optionalText(200),
            certificateNo: optionalText(100),
            note: optionalText(2000),
        })
        .strict(),
});

export const updateIsgCalibrationSchema = z.object({
    params: idParams,
    body: z
        .object({
            calibrationDate: dateString.optional(),
            result: calibrationResult.optional(),
            nextDate: dateString.nullable().optional(),
            performedBy: optionalText(200),
            certificateNo: optionalText(100),
            note: optionalText(2000),
        })
        .strict(),
});

/* ----------------------------- Periyodik kontrol ----------------------------- */

const controlResult = z.enum(["PASSED", "FAILED"], { message: "Sonuç seçiniz." });

export const createIsgPeriodicControlSchema = z.object({
    params: idParams,
    body: z
        .object({
            controlDate: dateString,
            result: controlResult,
            nextDate: dateString.nullable().optional(),
            performedBy: optionalText(200),
            reportNo: optionalText(100),
            note: optionalText(2000),
        })
        .strict(),
});

export const updateIsgPeriodicControlSchema = z.object({
    params: idParams,
    body: z
        .object({
            controlDate: dateString.optional(),
            result: controlResult.optional(),
            nextDate: dateString.nullable().optional(),
            performedBy: optionalText(200),
            reportNo: optionalText(100),
            note: optionalText(2000),
        })
        .strict(),
});

/* ---------------------------------- Sigorta ---------------------------------- */

export const createIsgInsuranceSchema = z.object({
    params: idParams,
    body: z
        .object({
            insurer: z.string().trim().min(1, "Sigorta şirketi zorunludur.").max(200),
            policyNo: optionalText(100),
            startDate: dateString,
            endDate: dateString,
            note: optionalText(2000),
        })
        .strict(),
});

export const updateIsgInsuranceSchema = z.object({
    params: idParams,
    body: z
        .object({
            insurer: z.string().trim().min(1, "Sigorta şirketi boş bırakılamaz.").max(200).optional(),
            policyNo: optionalText(100),
            startDate: dateString.optional(),
            endDate: dateString.optional(),
            note: optionalText(2000),
        })
        .strict(),
});

/* -------------------------------- Dosyalar -------------------------------- */

/**
 * trainings: sertifika, machines: satın alma sözleşmesi, maintenances: bakım formu,
 * calibrations: kalibrasyon sertifikası, periodic-controls: kontrol raporu, insurances: poliçe
 */
export const ISG_TRACKING_FILE_KINDS = [
    "trainings",
    "machines",
    "maintenances",
    "calibrations",
    "periodic-controls",
    "insurances",
] as const;
export type IsgTrackingFileKind = (typeof ISG_TRACKING_FILE_KINDS)[number];

export const isgTrackingFileSchema = z.object({
    params: z.object({ kind: z.enum(ISG_TRACKING_FILE_KINDS), id }),
});

/* ---------------------------------- Excel ---------------------------------- */

/** trainings: Personel Eğitimleri sekmesi, maintenance: Bakım ve Kalibrasyon sekmesi (makineler dahil) */
export const ISG_TRACKING_EXPORT_SHEETS = ["trainings", "maintenance"] as const;
export type IsgTrackingExportSheet = (typeof ISG_TRACKING_EXPORT_SHEETS)[number];

export const exportIsgTrackingSchema = z.object({
    query: z.object({ sheet: z.enum(ISG_TRACKING_EXPORT_SHEETS) }),
});

export type CreateIsgTrainingTypeInput = z.infer<typeof createIsgTrainingTypeSchema>["body"];
export type UpdateIsgTrainingTypeInput = z.infer<typeof updateIsgTrainingTypeSchema>["body"];
export type CreateIsgTrainingInput = z.infer<typeof createIsgTrainingSchema>["body"];
export type UpdateIsgTrainingInput = z.infer<typeof updateIsgTrainingSchema>["body"];
export type CreateIsgMachineInput = z.infer<typeof createIsgMachineSchema>["body"];
export type UpdateIsgMachineInput = z.infer<typeof updateIsgMachineSchema>["body"];
export type CreateIsgMaintenanceInput = z.infer<typeof createIsgMaintenanceSchema>["body"];
export type UpdateIsgMaintenanceInput = z.infer<typeof updateIsgMaintenanceSchema>["body"];
export type CreateIsgCalibrationInput = z.infer<typeof createIsgCalibrationSchema>["body"];
export type UpdateIsgCalibrationInput = z.infer<typeof updateIsgCalibrationSchema>["body"];
export type CreateIsgPeriodicControlInput = z.infer<typeof createIsgPeriodicControlSchema>["body"];
export type UpdateIsgPeriodicControlInput = z.infer<typeof updateIsgPeriodicControlSchema>["body"];
export type CreateIsgInsuranceInput = z.infer<typeof createIsgInsuranceSchema>["body"];
export type UpdateIsgInsuranceInput = z.infer<typeof updateIsgInsuranceSchema>["body"];
