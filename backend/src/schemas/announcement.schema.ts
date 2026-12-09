import { z } from "zod";

const idParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz numara."),
});

const title = z
  .string()
  .trim()
  .min(1, "Başlık zorunludur.")
  .max(120, "Başlık en fazla 120 karakter olabilir.");

const body = z
  .string()
  .trim()
  .min(1, "Duyuru metni zorunludur.")
  .max(5000, "Duyuru metni en fazla 5000 karakter olabilir.");

const priority = z.enum(["INFO", "IMPORTANT"], {
  error: "Geçerli bir önem derecesi seçin.",
});

const dateTime = z.iso.datetime({
  offset: true,
  error: "Geçerli bir tarih ve saat girin.",
});

/** Bitiş tarihi varsa yayın tarihinden sonra olmalı */
const datesInOrder = (data: { publishAt?: string; expiresAt?: string | null }) =>
  !data.publishAt ||
  !data.expiresAt ||
  new Date(data.expiresAt).getTime() > new Date(data.publishAt).getTime();

const DATES_MESSAGE = {
  message: "Bitiş tarihi, yayın tarihinden sonra olmalıdır.",
  path: ["expiresAt"],
};

export const announcementIdSchema = z.object({ params: idParams });

export const announcementAttachmentSchema = z.object({
  params: idParams.extend({
    attachmentId: z.coerce.number().int().positive("Geçersiz numara."),
  }),
});

export const createAnnouncementSchema = z.object({
  body: z
    .object({
      title,
      body,
      priority: priority.default("INFO"),
      /** false: taslak olarak kaydedilir, kimseye görünmez */
      isPublished: z.boolean().default(true),
      /** Boşsa hemen yayınlanır */
      publishAt: dateTime.optional(),
      expiresAt: dateTime.nullable().optional(),
    })
    .refine(datesInOrder, DATES_MESSAGE),
});

export const updateAnnouncementSchema = z.object({
  params: idParams,
  body: z
    .object({
      title: title.optional(),
      body: body.optional(),
      priority: priority.optional(),
      isPublished: z.boolean().optional(),
      publishAt: dateTime.optional(),
      expiresAt: dateTime.nullable().optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      "Değiştirilecek bir alan gönderilmelidir.",
    )
    .refine(datesInOrder, DATES_MESSAGE),
});

export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>["body"];
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>["body"];
