import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

const dateString = z
  .string()
  .refine(isValidDateString, "Tarih YYYY-AA-GG biçiminde olmalıdır.");

export const myReportSchema = z.object({
  query: z.object({
    date: dateString.optional(),
  }),
});

export const saveReportSchema = z.object({
  body: z.object({
    reportDate: dateString,
    title: z
      .string()
      .trim()
      .max(120, "Başlık en fazla 120 karakter olabilir."),
    // Biçim etiketleriyle birlikte üst sınır; düz metin sınırı serviste kontrol edilir.
    body: z.string().max(900_000, "Rapor metni çok uzun."),
    recipientIds: z
      .array(z.number().int().positive())
      .max(20, "En fazla 20 kişi seçilebilir."),
    // Yazan "Önemli" olarak işaretledi
    isImportant: z.boolean().optional(),
  }),
});

export const attachmentIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz dosya numarası."),
  }),
});

export const reportIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz rapor numarası."),
  }),
});

/** Rapora cevap yazma */
export const addCommentSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz rapor numarası."),
  }),
  body: z.object({
    body: z
      .string()
      .trim()
      .min(1, "Cevap boş olamaz.")
      .max(2000, "Cevap en fazla 2000 karakter olabilir."),
    // Eski sürümle uyum için alınır; yeni mesajlar ortaktır
    toUserId: z.number().int().positive("Cevabın kime yazıldığı seçilmeli."),
    // Mesajı göremeyecek kişiler (yazan seçer)
    hiddenFromIds: z
      .array(z.number().int().positive())
      .max(50, "En fazla 50 kişi seçilebilir.")
      .optional(),
  }),
});

const timeString = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saat SS:DD biçiminde olmalıdır.");

const leaveFields = {
  /** İsteğe bağlı: seçilmeden de girilebilir */
  type: z
    .enum(["ANNUAL", "SICK", "EXCUSE", "DUTY", "UNPAID", "OTHER"])
    .optional(),
  period: z.enum(["FULL_DAY", "MORNING", "AFTERNOON", "HOURS"]),
  startDate: dateString,
  endDate: dateString,
  startTime: timeString.optional(),
  endTime: timeString.optional(),
  note: z.string().trim().max(300, "Açıklama en fazla 300 karakter olabilir.").optional(),
  /** İşaretliyse iş günü sayısı yıllık izinden düşülür */
  deductAnnual: z.boolean().optional(),
};

/** Yönetici / Admin izin girer */
export const createLeaveSchema = z.object({
  body: z.object({
    userId: z.number().int().positive(),
    ...leaveFields,
  }),
});

/** Çalışan kendisi için izin talep eder */
export const requestLeaveSchema = z.object({
  body: z.object(leaveFields),
});

/** Talebi onayla / reddet */
export const decideLeaveSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz izin numarası."),
  }),
  body: z.object({
    approve: z.boolean(),
    note: z.string().trim().max(300).optional(),
  }),
});

export const leaveIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz izin numarası."),
  }),
});

/** İzin listesi: tarih aralığı */
export const listLeavesSchema = z.object({
  query: z.object({
    from: dateString,
    to: dateString,
  }),
});