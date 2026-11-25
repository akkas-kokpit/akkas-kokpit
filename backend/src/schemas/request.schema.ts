import { z } from "zod";

const id = (label: string) =>
  z.coerce.number().int().positive(`Geçersiz ${label} numarası.`);

const priority = z.enum(["LOW", "NORMAL", "HIGH"], {
  message: "Geçersiz aciliyet.",
});

const status = z.enum(["NEW", "IN_PROGRESS", "DONE", "REJECTED", "CANCELLED"], {
  message: "Geçersiz durum.",
});

export const REQUEST_TITLE_MAX = 120;
export const REQUEST_BODY_MAX = 5000;
export const REQUEST_COMMENT_MAX = 3000;

export const requestIdSchema = z.object({
  params: z.object({ id: id("talep") }),
});

export const requestAttachmentIdSchema = z.object({
  params: z.object({ id: id("dosya") }),
});

/** Yeni talep */
export const createRequestSchema = z.object({
  body: z.object({
    title: z
      .string()
      .trim()
      .min(1, "Başlık zorunludur.")
      .max(REQUEST_TITLE_MAX, `Başlık en fazla ${REQUEST_TITLE_MAX} karakter olabilir.`),
    description: z
      .string()
      .trim()
      .min(1, "Açıklama zorunludur.")
      .max(REQUEST_BODY_MAX, `Açıklama en fazla ${REQUEST_BODY_MAX} karakter olabilir.`),
    priority: priority.default("NORMAL"),
    /** Talebi kimin karşılayacağı; boşsa ("Bilmiyorum") yöneticilere düşer */
    assigneeId: id("kişi").nullable().default(null),
  }),
});

/** Liste / Excel: hangi talepler (görünüm) */
const view = z.enum(["all", "mine", "assigned"]).default("all");

export const listRequestsSchema = z.object({
  query: z.object({ view }),
});

export const exportRequestsSchema = z.object({
  query: z.object({ view }),
});

/** Yanıt ya da iç not */
export const addRequestCommentSchema = z.object({
  params: z.object({ id: id("talep") }),
  body: z.object({
    body: z
      .string()
      .trim()
      .min(1, "Bir metin yazın.")
      .max(REQUEST_COMMENT_MAX, `En fazla ${REQUEST_COMMENT_MAX} karakter yazılabilir.`),
    internal: z.boolean().default(false),
  }),
});

/** Durum değişikliği. Reddederken gerekçe zorunludur (serviste). */
export const changeRequestStatusSchema = z.object({
  params: z.object({ id: id("talep") }),
  body: z.object({
    status,
    note: z.string().trim().max(REQUEST_COMMENT_MAX).optional(),
  }),
});

/** Atama / devretme. Not isteğe bağlıdır; yazılırsa talebin yazışmasına eklenir. */
export const assignRequestSchema = z.object({
  params: z.object({ id: id("talep") }),
  body: z.object({
    assigneeId: id("kişi").nullable(),
    note: z
      .string()
      .trim()
      .max(REQUEST_COMMENT_MAX, `Not en fazla ${REQUEST_COMMENT_MAX} karakter olabilir.`)
      .optional(),
  }),
});

export const changeRequestPrioritySchema = z.object({
  params: z.object({ id: id("talep") }),
  body: z.object({ priority }),
});
