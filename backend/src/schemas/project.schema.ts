import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

const id = (label: string) =>
  z.coerce.number().int().positive(`Geçersiz ${label} numarası.`);

export const PROJECT_NAME_MAX = 120;
export const PROJECT_DESCRIPTION_MAX = 2000;
export const TASK_TITLE_MAX = 200;
export const TASK_DESCRIPTION_MAX = 10000;
export const TASK_COMMENT_MAX = 5000;
export const LABEL_NAME_MAX = 30;

/** Frontend'deki etiket paleti ile aynı */
export const LABEL_COLORS = [
  "slate",
  "sky",
  "emerald",
  "amber",
  "red",
  "violet",
  "pink",
  "teal",
] as const;

export const taskStatus = z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "CANCELLED"], {
  message: "Geçersiz durum.",
});

export const taskPriority = z.enum(["LOW", "NORMAL", "HIGH", "URGENT"], {
  message: "Geçersiz öncelik.",
});

const memberRole = z.enum(["MANAGER", "MEMBER"], { message: "Geçersiz rol." });

const dueDate = z
  .string()
  .refine(isValidDateString, "Geçersiz tarih.")
  .nullable();

const projectName = z
  .string()
  .trim()
  .min(1, "Proje adı zorunludur.")
  .max(PROJECT_NAME_MAX, `Proje adı en fazla ${PROJECT_NAME_MAX} karakter olabilir.`);

const projectDescription = z
  .string()
  .trim()
  .max(
    PROJECT_DESCRIPTION_MAX,
    `Açıklama en fazla ${PROJECT_DESCRIPTION_MAX} karakter olabilir.`,
  );

const taskTitle = z
  .string()
  .trim()
  .min(1, "Başlık zorunludur.")
  .max(TASK_TITLE_MAX, `Başlık en fazla ${TASK_TITLE_MAX} karakter olabilir.`);

const taskDescription = z
  .string()
  .trim()
  .max(TASK_DESCRIPTION_MAX, `Açıklama en fazla ${TASK_DESCRIPTION_MAX} karakter olabilir.`);

const labelIds = z.array(id("etiket")).max(10, "Bir iş paketine en fazla 10 etiket eklenebilir.");

/* ---------------- Parametreler ---------------- */

export const projectIdSchema = z.object({
  params: z.object({ id: id("proje") }),
});

export const taskIdSchema = z.object({
  params: z.object({ taskId: id("iş paketi") }),
});

export const commentIdSchema = z.object({
  params: z.object({ commentId: id("yorum") }),
});

export const attachmentIdSchema = z.object({
  params: z.object({ attachmentId: id("dosya") }),
});

export const labelIdSchema = z.object({
  params: z.object({ labelId: id("etiket") }),
});

/* ---------------- Proje raporu ---------------- */

export const projectReportSchema = z.object({
  query: z.object({
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Geçersiz ay (ör. 2026-12)."),
    projectId: id("proje").optional(),
    teamId: id("ekip").optional(),
    userId: id("kişi").optional(),
  }),
});

/* ---------------- Proje ---------------- */

export const createProjectSchema = z.object({
  body: z.object({
    /** Görev numaralarının ön eki: WEB → WEB-12 */
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(
        /^[A-Z][A-Z0-9]{1,9}$/,
        "Proje kodu harfle başlamalı; 2-10 harf ya da rakam olmalı (ör. WEB).",
      ),
    name: projectName,
    description: projectDescription.default(""),
    /** Oluşturan kişi kendiliğinden yönetici olur; bunlar üye olarak eklenir */
    memberIds: z.array(id("kişi")).max(200).default([]),
    teamIds: z.array(id("ekip")).max(50).default([]),
  }),
});

export const updateProjectSchema = z.object({
  params: z.object({ id: id("proje") }),
  body: z.object({
    name: projectName.optional(),
    description: projectDescription.optional(),
  }),
});

export const archiveProjectSchema = z.object({
  params: z.object({ id: id("proje") }),
  body: z.object({ archived: z.boolean() }),
});

/* ---------------- Üyeler ve ekipler ---------------- */

export const addMemberSchema = z.object({
  params: z.object({ id: id("proje") }),
  body: z.object({
    userId: id("kişi"),
    role: memberRole.default("MEMBER"),
  }),
});

export const memberParamsSchema = z.object({
  params: z.object({ id: id("proje"), userId: id("kişi") }),
});

export const updateMemberSchema = z.object({
  params: z.object({ id: id("proje"), userId: id("kişi") }),
  body: z.object({ role: memberRole }),
});

export const addTeamSchema = z.object({
  params: z.object({ id: id("proje") }),
  body: z.object({ teamId: id("ekip") }),
});

export const teamParamsSchema = z.object({
  params: z.object({ id: id("proje"), teamId: id("ekip") }),
});

/* ---------------- Etiketler ---------------- */

const labelBody = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Etiket adı zorunludur.")
    .max(LABEL_NAME_MAX, `Etiket adı en fazla ${LABEL_NAME_MAX} karakter olabilir.`),
  color: z.enum(LABEL_COLORS, { message: "Geçersiz renk." }),
});

export const createLabelSchema = z.object({
  params: z.object({ id: id("proje") }),
  body: labelBody,
});

export const updateLabelSchema = z.object({
  params: z.object({ labelId: id("etiket") }),
  body: labelBody,
});

/* ---------------- Görevler ---------------- */

export const createTaskSchema = z.object({
  params: z.object({ id: id("proje") }),
  body: z.object({
    title: taskTitle,
    description: taskDescription.default(""),
    status: taskStatus.default("TODO"),
    priority: taskPriority.default("NORMAL"),
    assigneeId: id("kişi").nullable().default(null),
    startDate: dueDate.default(null),
    dueDate: dueDate.default(null),
    labelIds: labelIds.default([]),
    /** Alt görev açılıyorsa üst görev (aynı projede) */
    parentId: id("üst iş paketi").nullable().default(null),
  }),
});

/** Yalnızca gönderilen alanlar değişir */
export const updateTaskSchema = z.object({
  params: z.object({ taskId: id("iş paketi") }),
  body: z
    .object({
      title: taskTitle.optional(),
      description: taskDescription.optional(),
      priority: taskPriority.optional(),
      assigneeId: id("kişi").nullable().optional(),
      startDate: dueDate.optional(),
      dueDate: dueDate.optional(),
      labelIds: labelIds.optional(),
    })
    .refine((body) => Object.values(body).some((value) => value !== undefined), {
      message: "Değiştirilecek bir alan gönderilmedi.",
    }),
});

/** Panoda taşıma: yeni sütun ve hangi görevin altına bırakıldığı (null: en üste) */
export const moveTaskSchema = z.object({
  params: z.object({ taskId: id("iş paketi") }),
  body: z.object({
    status: taskStatus,
    afterTaskId: id("iş paketi").nullable().default(null),
  }),
});

export const addTaskCommentSchema = z.object({
  params: z.object({ taskId: id("iş paketi") }),
  body: z.object({
    body: z
      .string()
      .trim()
      .min(1, "Bir metin yazın.")
      .max(TASK_COMMENT_MAX, `En fazla ${TASK_COMMENT_MAX} karakter yazılabilir.`),
  }),
});
