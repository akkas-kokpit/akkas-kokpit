import { z } from "zod";

import { AUTO_SOURCES } from "../services/performance-auto.service.js";

const id = z.coerce.number().int().positive("Geçersiz numara.");
const text = (max: number) =>
  z.string().trim().max(max, `En fazla ${max} karakter yazılabilir.`).nullable().optional();
const weight = z.number().int().min(0).max(100);

export const dashboardSchema = z.object({
  query: z.object({ periodId: id.optional() }),
});

const periodType = z.enum(["WEEKLY", "MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY", "CUSTOM"]);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalı.");

/**
 * Yeni dönem: tip + dönemin içindeki herhangi bir gün (startDate). Özel tipte
 * bitiş de verilir. Eski istemciler için { year, month } aylık dönem açar.
 */
export const createPeriodSchema = z.object({
  body: z.union([
    z.object({
      type: periodType,
      startDate: day,
      endDate: day.optional(),
      name: z.string().trim().max(120).optional(),
    }),
    z.object({
      year: z.number().int().min(2024).max(2100),
      month: z.number().int().min(1).max(12),
    }),
  ]),
});

export const periodStatusSchema = z.object({
  params: z.object({ periodId: id }),
  body: z.object({ status: z.enum(["OPEN", "CLOSED", "LOCKED"]) }),
});

export const periodIdSchema = z.object({
  params: z.object({ periodId: id }),
});

export const employeeDetailSchema = z.object({
  params: z.object({ periodId: id, employeeId: id }),
});

export const peerRequestSchema = z.object({
  params: z.object({ periodId: id }),
  body: z.object({
    employeeId: z.number().int().positive(),
    reviewerIds: z
      .array(z.number().int().positive())
      .min(1, "En az bir kişi seçin.")
      .max(10, "En fazla 10 kişi seçilebilir."),
  }),
});

export const reviewIdSchema = z.object({
  params: z.object({ reviewId: id }),
});

export const saveReviewSchema = z.object({
  params: z.object({ reviewId: id }),
  body: z.object({
    answers: z
      .array(
        z.object({
          competencyId: z.number().int().positive(),
          // Ölçek forma göre serviste kontrol edilir (0-100 ya da 1-5)
          score: z.number().int().min(0, "Geçersiz puan.").max(100, "Geçersiz puan."),
          comment: text(1000),
        }),
      )
      .max(50),
    strengths: text(3000),
    improvements: text(3000),
    comment: text(3000),
    submit: z.boolean().optional(),
  }),
});

export const settingsSchema = z.object({
  body: z.object({
    kpiWeight: weight,
    managerWeight: weight,
    peerWeight: weight,
    selfWeight: weight,
    punctualityWeight: weight,
    latePenaltyPerDay: z.number().int().min(0).max(100),
    visitTargetMonthly: z.number().int().min(1).max(1000),
    offerTargetMonthly: z.number().int().min(1).max(1000),
    trialMode: z.boolean(),
    targetScore: z.number().int().min(0).max(100),
    selfReviewEnabled: z.boolean(),
    peerMinCount: z.number().int().min(1).max(10),
    periodType: periodType.optional(),
  }),
});

const competencyBody = z.object({
  name: z.string().trim().min(1, "Yetkinlik adı zorunludur.").max(120),
  description: text(500),
  forManager: z.boolean(),
  forPeer: z.boolean(),
  forSelf: z.boolean(),
  forDepartment: z.boolean().optional(),
  forLeader: z.boolean().optional(),
  weight: z.number().int().min(0).max(100).optional(),
  systemHint: z
    .enum(Object.keys(AUTO_SOURCES) as [string, ...string[]])
    .nullable()
    .optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  isActive: z.boolean().optional(),
});

export const createCompetencySchema = z.object({ body: competencyBody });

export const updateCompetencySchema = z.object({
  params: z.object({ competencyId: id }),
  body: competencyBody.partial(),
});

export const activitySchema = z.object({
  query: z.object({
    userId: id.optional(),
    range: z.enum(["week", "month"]).optional(),
  }),
});

export const startDepartmentRatingSchema = z.object({
  params: z.object({ periodId: id }),
  body: z.object({ teamId: z.number().int().positive() }),
});

export const ratingIdSchema = z.object({
  params: z.object({ ratingId: id }),
});

export const saveDepartmentRatingSchema = z.object({
  params: z.object({ ratingId: id }),
  body: saveReviewSchema.shape.body.pick({ answers: true, comment: true, submit: true }),
});

export const KPI_SOURCES = [
  "MANUAL",
  "OFFER_COUNT",
  "OFFER_CONVERSION",
  "VISIT_COUNT",
  "REPORT_RATE",
  "TASK_DONE_COUNT",
  "TASK_ON_TIME_RATE",
] as const;

const kpiBody = z.object({
  name: z.string().trim().min(1, "KPI adı zorunludur.").max(120),
  description: text(300),
  unit: z.string().trim().min(1, "Birim zorunludur.").max(20),
  direction: z.enum(["HIGHER_IS_BETTER", "LOWER_IS_BETTER"]),
  source: z.enum(KPI_SOURCES),
  target: z.number().positive("Hedef 0'dan büyük olmalı.").max(1e12),
  weight: z.number().int().min(0).max(100),
  scaleTarget: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const kpiTemplateSchema = z.object({
  params: z.object({ teamId: id }),
  body: z.object({ key: z.string().min(1) }),
});

export const createKpiSchema = z.object({
  params: z.object({ teamId: id }),
  body: kpiBody,
});

export const updateKpiSchema = z.object({
  params: z.object({ kpiId: id }),
  body: kpiBody.partial(),
});

export const kpiResultSchema = z.object({
  params: z.object({ kpiId: id, periodId: id }),
  body: z.object({
    actual: z.number().min(0).max(1e12).nullable().optional(),
    target: z.number().positive().max(1e12).nullable().optional(),
    note: text(500),
  }),
});

export const listGoalsSchema = z.object({
  params: z.object({ periodId: id }),
  query: z.object({ userId: id.optional() }),
});

export const createGoalSchema = z.object({
  params: z.object({ periodId: id }),
  body: z.object({
    userId: z.number().int().positive().optional(),
    title: z.string().trim().min(1, "Hedef zorunludur.").max(200),
    description: text(2000),
  }),
});

export const updateGoalSchema = z.object({
  params: z.object({ goalId: id }),
  body: z.object({
    title: z.string().trim().min(1).max(200).optional(),
    description: text(2000),
    employeeNote: text(2000),
    score: z.number().int().min(0).max(100).nullable().optional(),
    managerComment: text(2000),
  }),
});

export const goalIdSchema = z.object({
  params: z.object({ goalId: id }),
});

export const personalKpiListSchema = z.object({
  params: z.object({ periodId: id, employeeId: id }),
});

export const createPersonalKpiSchema = z.object({
  params: z.object({ employeeId: id }),
  body: kpiBody,
});

export const updatePersonalKpiSchema = z.object({
  params: z.object({ kpiId: id }),
  body: kpiBody.partial(),
});

export const copyPersonalKpiSchema = z.object({
  params: z.object({ employeeId: id }),
  body: z.object({ teamId: z.number().int().positive() }),
});

export const personalKpiResultSchema = z.object({
  params: z.object({ kpiId: id, periodId: id }),
  body: kpiResultSchema.shape.body,
});
