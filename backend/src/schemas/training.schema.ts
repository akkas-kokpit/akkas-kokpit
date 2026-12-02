import { z } from "zod";

const idParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz numara."),
});

const pageHref = z
  .string()
  .trim()
  .regex(/^\/[a-z0-9\-/]*$/, "Geçersiz sayfa adresi.")
  .max(120);

const pagePermission = z
  .string()
  .trim()
  .regex(/^[a-z0-9-]+:[a-z0-9-]+$/, "Geçersiz sayfa izni.");

const title = z
  .string()
  .trim()
  .min(1, "Başlık zorunludur.")
  .max(80, "Başlık en fazla 80 karakter olabilir.");

/** Kokpit dışı konunun adı: "DİA", "Outlook" */
const category = z
  .string()
  .trim()
  .min(1, "Konu adı zorunludur.")
  .max(60, "Konu adı en fazla 60 karakter olabilir.");

const description = z
  .string()
  .trim()
  .max(1000, "Açıklama en fazla 1000 karakter olabilir.")
  .nullable();

export const trainingIdSchema = z.object({ params: idParams });

/** Başlık ya bir Kokpit sayfasına (pageHref + pagePermission) ya da bir konuya (category) bağlıdır */
export const createTrainingSchema = z.object({
  body: z
    .object({
      pageHref: pageHref.optional(),
      pagePermission: pagePermission.optional(),
      category: category.optional(),
      title,
      description: description.optional(),
      showInPage: z.boolean().optional(),
    })
    .refine(
      (data) =>
        data.category
          ? !data.pageHref && !data.pagePermission
          : Boolean(data.pageHref && data.pagePermission),
      "Bir Kokpit sayfası ya da bir konu seçilmelidir.",
    ),
});

export const updateTrainingSchema = z.object({
  params: idParams,
  body: z
    .object({
      title: title.optional(),
      description: description.optional(),
      showInPage: z.boolean().optional(),
      /** Yalnızca Kokpit dışı başlıklarda: başka konuya taşır */
      category: category.optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      "Değiştirilecek bir alan gönderilmelidir.",
    ),
});

/** Bir sayfanın ya da konunun başlıklarının yeni sırası */
export const reorderTrainingSchema = z.object({
  body: z
    .object({
      pageHref: pageHref.optional(),
      category: category.optional(),
      ids: z.array(z.number().int().positive()).min(1).max(100),
    })
    .refine(
      (data) => Boolean(data.pageHref) !== Boolean(data.category),
      "Sayfa ya da konu gönderilmelidir.",
    ),
});

export const watchedSchema = z.object({
  params: idParams,
  body: z.object({ watched: z.boolean() }),
});

export const fileKindSchema = z.object({
  params: idParams.extend({ kind: z.enum(["video", "guide"]) }),
});

export type CreateTrainingInput = z.infer<typeof createTrainingSchema>["body"];
export type UpdateTrainingInput = z.infer<typeof updateTrainingSchema>["body"];
