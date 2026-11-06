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
    // Cevabın yazıldığı kişi: cevabı yalnızca yazan ve bu kişi görür
    toUserId: z.number().int().positive("Cevabın kime yazıldığı seçilmeli."),
  }),
});