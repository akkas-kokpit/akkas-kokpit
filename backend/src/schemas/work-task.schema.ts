import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";
import {
  TASK_COMMENT_MAX,
  TASK_DESCRIPTION_MAX,
  TASK_TITLE_MAX,
  taskPriority,
  taskStatus,
} from "./project.schema.js";

const id = (label: string) =>
  z.coerce.number().int().positive(`Geçersiz ${label} numarası.`);

const dueDate = z
  .string()
  .refine(isValidDateString, "Geçersiz tarih.")
  .nullable();

const title = z
  .string()
  .trim()
  .min(1, "Başlık zorunludur.")
  .max(TASK_TITLE_MAX, `Başlık en fazla ${TASK_TITLE_MAX} karakter olabilir.`);

const description = z
  .string()
  .trim()
  .max(TASK_DESCRIPTION_MAX, `Açıklama en fazla ${TASK_DESCRIPTION_MAX} karakter olabilir.`);

/* ---------------- Parametreler ---------------- */

export const workTaskIdSchema = z.object({
  params: z.object({ taskId: id("görev") }),
});

export const workTaskCommentIdSchema = z.object({
  params: z.object({ commentId: id("yorum") }),
});

export const workTaskAttachmentIdSchema = z.object({
  params: z.object({ attachmentId: id("dosya") }),
});

/* ---------------- Görevler ---------------- */

export const createWorkTaskSchema = z.object({
  body: z.object({
    title,
    description: description.default(""),
    priority: taskPriority.default("NORMAL"),
    assigneeId: id("kişi"),
    dueDate: dueDate.default(null),
    projectId: id("proje").nullable().default(null),
  }),
});

/** Yalnızca gönderilen alanlar değişir (atayan taraf) */
export const updateWorkTaskSchema = z.object({
  params: z.object({ taskId: id("görev") }),
  body: z
    .object({
      title: title.optional(),
      description: description.optional(),
      priority: taskPriority.optional(),
      assigneeId: id("kişi").optional(),
      dueDate: dueDate.optional(),
      projectId: id("proje").nullable().optional(),
    })
    .refine((body) => Object.values(body).some((value) => value !== undefined), {
      message: "Değiştirilecek bir alan gönderilmedi.",
    }),
});

/** Durum değişikliği: atanan kişi ve atayan taraf */
export const workTaskStatusSchema = z.object({
  params: z.object({ taskId: id("görev") }),
  body: z.object({ status: taskStatus }),
});

export const addWorkTaskCommentSchema = z.object({
  params: z.object({ taskId: id("görev") }),
  body: z.object({
    body: z
      .string()
      .trim()
      .min(1, "Bir metin yazın.")
      .max(TASK_COMMENT_MAX, `En fazla ${TASK_COMMENT_MAX} karakter yazılabilir.`),
  }),
});

/* ---------------- Rapor ---------------- */

export const workTaskReportSchema = z.object({
  query: z.object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Geçersiz ay (ör. 2026-12)."),
    teamId: id("ekip").optional(),
  }),
});
