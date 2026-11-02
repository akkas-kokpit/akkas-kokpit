import { z } from "zod";
const text = z.string().trim().min(1).max(200);
const km = z.number().int().min(0).max(2147483647);
// Para değerleri JSON içinde noktalı ondalık metin olarak alınır.
const money = z.string().regex(
    /^\d{1,12}(\.\d{1,2})?$/,
    "Tutar noktalı ondalık metin olmalı. Örnek: 1538.50",
);
const date = z.iso.date().transform(
    value => new Date(`${value}T00:00:00.000Z`),
);
export const vehicleParams = z.object({ vehicleId: z.coerce.number().int().positive() });
export const recordParams = vehicleParams.extend({ id: z.coerce.number().int().positive() });
export const vehiclePolicyBody = z.strictObject({ type: text, insuranceCompany: text, policyNumber: text, startDate: date, endDate: date, premium: money.nullable().optional(), sentToAccounting: z.boolean().optional() });
export const vehicleTaxBody = z.strictObject({ period: text, dueDate: date, taxType: text.default("MTV"), amount: money, isPaid: z.boolean().optional(), paymentDate: date.nullable().optional() });
export const vehicleMaintenanceBody = z.strictObject({ date, mileage: km, type: text, serviceName: text.nullable().optional(), servicePhone: z.string().trim().max(40).nullable().optional(), operations: z.string().trim().min(1).max(10000), amount: money.nullable().optional(), nextDate: date.nullable().optional(), nextMileage: km.nullable().optional() });
export const vehicleInspectionBody = z.strictObject({ date, validUntil: date, institution: text, result: text });
export const vehicleTollTagBody = z.strictObject({ type: z.enum(["HGS", "OGS"]), institution: text, tagNumber: z.string().trim().max(100).nullable().optional(), isActive: z.boolean().optional() });
export const fuelBody = z.strictObject({ fuelType: z.enum(["Dizel", "Benzin", "LPG", "Hibrit", "Elektrik"]), hasRing: z.boolean().nullable().optional(), hasCard: z.boolean().nullable().optional(), hasUtts: z.boolean().nullable().optional(), installationPoint: z.string().trim().max(200).nullable().optional(), hasUttsInvoice: z.boolean().nullable().optional() });
export const tireBody = z.strictObject({ size: text, storageLocation: text.nullable().optional(), responsiblePerson: text.nullable().optional(), nextChangeDate: date.nullable().optional() });
export const tireChangeBody = z.strictObject({ date, operation: z.enum(["Kışlık takıldı", "Yazlık takıldı", "Yeni alındı"]), quantity: z.number().int().min(1).max(100).nullable().optional(), supplier: text.nullable().optional(), notes: z.string().trim().max(10000).nullable().optional() });
export const identityBody = z.strictObject({ registrationOwner: text.nullable().optional(), lastKnownKm: km.nullable().optional() }).refine(value => Object.keys(value).length > 0, "En az bir alan gönderin.");
/** Bildirimler: kaç gün kala uyarılsın (varsayılan 15) */
export const alertsQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(15) });
