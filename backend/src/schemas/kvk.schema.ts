import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

/* KVK Yönetim Paneli isteklerinin kontrolleri. Gövdeler controller'da bu şemalarla ayrıştırılır. */

const id = (message: string) => z.coerce.number({ error: message }).int(message).positive(message);

const idParams = z.object({ id: id("Kayıt numarası geçersiz.") });

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `En fazla ${max} karakter yazılabilir.`)
    .transform((value) => value || null)
    .nullable()
    .optional();

const date = z
  .string()
  .refine(isValidDateString, "Tarih geçersiz.")
  .nullable()
  .optional();

const months = z.coerce
  .number({ error: "Süreyi ay olarak yazın." })
  .int("Süre tam sayı olmalı.")
  .min(1, "Süre en az 1 ay olmalı.")
  .max(120, "Süre en fazla 120 ay olabilir.")
  .nullable()
  .optional();

const yesNo = z.boolean().nullable().optional();
const document = z.enum(["NONE", "COPY", "ORIGINAL"], { error: "Sözleşme durumu geçersiz." }).optional();

const firmName = z
  .string({ error: "Firma adını yazın." })
  .trim()
  .min(2, "Firma adı en az 2 karakter olmalı.")
  .max(250, "Firma adı en fazla 250 karakter olabilir.");

const expertName = z
  .string({ error: "Uzman adını yazın." })
  .trim()
  .min(2, "Uzman adı en az 2 karakter olmalı.")
  .max(80, "Uzman adı en fazla 80 karakter olabilir.");

const expertId = id("Uzman seçimi geçersiz.").nullable();
const customerId = id("Firma seçimi geçersiz.").nullable();

export const kvkIdSchema = z.object({ params: idParams });

export const createKvkFirmBody = z.object({
  name: firmName,
  shortName: text(80),
  expertId: expertId.optional(),
  customerId: customerId.optional(),
});
export const createKvkFirmSchema = z.object({ body: createKvkFirmBody });

export const updateKvkFirmBody = z.object({
  name: firmName.optional(),
  shortName: text(80),
  customerId: customerId.optional(),
  status: z.enum(["ACTIVE", "ENDED"]).optional(),
  tracking: z.enum(["MONTHLY", "PERIODIC", "YEARLY", "YEARLY_NEW"], { error: "Takip seçimi geçersiz." }).optional(),
  billing: z.enum(["OK", "WAITING", "PROBLEM"], { error: "Fatura durumu geçersiz." }).optional(),
  notStarted: z.boolean().optional(),
  inAudit: z.boolean().optional(),
  mustVisitMonthly: z.boolean().optional(),
  startYear: z.coerce.number().int().min(2000, "Yıl geçersiz.").max(2100, "Yıl geçersiz.").nullable().optional(),
  returning: z.boolean().optional(),
  contactName: text(500),
  phone: text(300),
  email: text(500),
  address: text(500),
  description: text(1000),
  signedBy: text(120),
  consultingDocument: document,
  consultingNo: text(60),
  contractDate: date,
  endDate: date,
  durationMonths: months,
  autoRenew: yesNo,
  prokvkDocument: document,
  prokvkNo: text(60),
  prokvkOpenedAt: date,
  prokvkNote: text(1000),
  prokvkMonths: months,
  prokvkAutoRenew: yesNo,
  prokvkCpi: yesNo,
  salesperson: text(120),
  meetingBy: text(120),
  visitedBy: text(120),
  offerText: text(500),
  currentFee: text(200),
  currentFeeInvoiced: yesNo,
  auditFee: text(200),
  auditCount: z.coerce.number().int().min(0, "Denetim sayısı geçersiz.").max(1000, "Denetim sayısı geçersiz.").nullable().optional(),
  expertHistory: text(500),
  verbisRegistered: yesNo,
  /** Gönderilen yıllar yazılır, gönderilmeyenlere dokunulmaz; ikisi de boşsa yıl silinir */
  years: z
    .array(z.object({ year: z.number().int().min(2010).max(2100), fee: text(300), training: text(300), feeInvoiced: yesNo }))
    .max(30)
    .optional(),
});
export const updateKvkFirmSchema = z.object({ params: idParams, body: updateKvkFirmBody });

export const moveKvkFirmsBody = z.object({
  firmIds: z
    .array(id("Firma seçimi geçersiz."), { error: "Firma seçin." })
    .min(1, "En az bir firma seçin.")
    .max(1000, "Bir seferde en fazla 1000 firma taşınabilir."),
  /** null = atamayı kaldır */
  expertId,
});
export const moveKvkFirmsSchema = z.object({ body: moveKvkFirmsBody });

export const addKvkNoteBody = z.object({
  text: z.string({ error: "Not yazın." }).trim().min(1, "Not yazın.").max(4000, "Not en fazla 4000 karakter olabilir."),
});
export const addKvkNoteSchema = z.object({ params: idParams, body: addKvkNoteBody });

export const createKvkExpertBody = z.object({ name: expertName });
export const createKvkExpertSchema = z.object({ body: createKvkExpertBody });

export const updateKvkExpertBody = z.object({ name: expertName.optional(), isActive: z.boolean().optional() });
export const updateKvkExpertSchema = z.object({ params: idParams, body: updateKvkExpertBody });
