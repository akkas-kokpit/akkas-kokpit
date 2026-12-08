import { z } from "zod";

const id = z.coerce.number().int().positive("Geçersiz numara.");
const text = (max: number) =>
  z.string().trim().max(max, `En fazla ${max} karakter yazılabilir.`).nullable().optional();
const weight = z.number().int().min(0).max(100);

export const dashboardSchema = z.object({
  query: z.object({ periodId: id.optional() }),
});

export const createPeriodSchema = z.object({
  body: z.object({
    year: z.number().int().min(2024).max(2100),
    month: z.number().int().min(1).max(12),
  }),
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
    targetScore: z.number().int().min(0).max(100),
    selfReviewEnabled: z.boolean(),
    peerMinCount: z.number().int().min(1).max(10),
  }),
});

const competencyBody = z.object({
  name: z.string().trim().min(1, "Yetkinlik adı zorunludur.").max(120),
  description: text(500),
  forManager: z.boolean(),
  forPeer: z.boolean(),
  forSelf: z.boolean(),
  forDepartment: z.boolean().optional(),
  weight: z.number().int().min(0).max(100).optional(),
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
