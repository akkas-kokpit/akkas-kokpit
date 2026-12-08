import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { performanceController as c } from "../modules/performance/performance.module.js";
import {
  activitySchema,
  createCompetencySchema,
  createPeriodSchema,
  dashboardSchema,
  employeeDetailSchema,
  peerRequestSchema,
  periodIdSchema,
  periodStatusSchema,
  ratingIdSchema,
  reviewIdSchema,
  saveDepartmentRatingSchema,
  saveReviewSchema,
  settingsSchema,
  startDepartmentRatingSchema,
  updateCompetencySchema,
} from "../schemas/performance.schema.js";

/**
 * Performans değerlendirmesi (KPI ve Performans ekranı).
 * Kim neyi görür, kim neyi doldurur: services/performance.service.ts
 *
 * Form doldurma uçları yalnızca oturum ister: başka departmandan
 * değerlendirme istenen kişide "kpi:view" olmayabilir; form ona atanmışsa
 * doldurabilir. Gerisi KPI izinleriyle korunur.
 */
export const performanceRouter = Router();

performanceRouter.use(authenticate, requirePasswordChanged);

// Bana atanan formlar
performanceRouter.get("/reviews/:reviewId", validate(reviewIdSchema), c.getReview);
performanceRouter.put("/reviews/:reviewId", validate(saveReviewSchema), c.saveReview);

/** Performansım (herkes) ya da Performans Yönetimi */
const self = requirePermission("my-performance:view", "kpi:view");
/** Performans Yönetimi (yönetici / İK) */
const view = requirePermission("kpi:view");
const manage = requirePermission("kpi:manage");

// Ekip ve kurum verileri serviste kişinin yetkisine göre süzülür
performanceRouter.get("/dashboard", self, validate(dashboardSchema), c.dashboard);
performanceRouter.get("/people", view, c.listPeople);
performanceRouter.get("/configuration", view, c.getConfiguration);

// Dönemler
performanceRouter.get("/periods", self, c.listPeriods);
performanceRouter.post("/periods", manage, validate(createPeriodSchema), c.createPeriod);
performanceRouter.patch(
  "/periods/:periodId/status",
  requirePermission("kpi:lock"),
  validate(periodStatusSchema),
  c.changePeriodStatus,
);
performanceRouter.post(
  "/periods/:periodId/generate",
  manage,
  validate(periodIdSchema),
  c.generateReviews,
);

// Kişi karnesi ve departmanlar arası istekler (yönetici ya da İK; serviste kontrol edilir)
// Kişi kendi karnesini (dönem kapanınca), yönetici ekibini görür: serviste kontrol edilir
performanceRouter.get(
  "/periods/:periodId/employees/:employeeId",
  self,
  validate(employeeDetailSchema),
  c.employeeDetail,
);
performanceRouter.post(
  "/periods/:periodId/peer-reviews",
  view,
  validate(peerRequestSchema),
  c.requestPeerReviews,
);
performanceRouter.delete("/reviews/:reviewId", view, validate(reviewIdSchema), c.deleteReview);

// Haftalık / aylık grafikler (kendisi, yöneticisi, tüm personeli görenler)
performanceRouter.get("/activity", self, validate(activitySchema), c.activity);

// Departman puanlama (çalışan diğer departmanları puanlar)
performanceRouter.get(
  "/periods/:periodId/department-ratings",
  self,
  validate(periodIdSchema),
  c.listDepartmentsToRate,
);
performanceRouter.post(
  "/periods/:periodId/department-ratings",
  self,
  validate(startDepartmentRatingSchema),
  c.startDepartmentRating,
);
performanceRouter.get(
  "/periods/:periodId/department-results",
  self,
  validate(periodIdSchema),
  c.departmentResults,
);
performanceRouter.get("/department-ratings/:ratingId", self, validate(ratingIdSchema), c.getDepartmentRating);
performanceRouter.put(
  "/department-ratings/:ratingId",
  self,
  validate(saveDepartmentRatingSchema),
  c.saveDepartmentRating,
);

// Ayarlar ve yetkinlikler
performanceRouter.put("/settings", manage, validate(settingsSchema), c.updateSettings);
performanceRouter.post("/competencies", manage, validate(createCompetencySchema), c.createCompetency);
performanceRouter.patch(
  "/competencies/:competencyId",
  manage,
  validate(updateCompetencySchema),
  c.updateCompetency,
);
