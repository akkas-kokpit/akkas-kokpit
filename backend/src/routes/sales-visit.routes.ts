import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requireRole,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { salesVisitController } from "../modules/sales-visit/sales-visit.module.js";
import {
  createSalesVisitSchema,
  mySalesVisitDaySchema,
  salesVisitIdSchema,
  submitSalesVisitDaySchema,
  updateSalesVisitSchema,
  listSalesVisitsSchema,
  searchSalesVisitsSchema,
  salesVisitFirmHistorySchema,
  teamSalesVisitDaySchema,
} from "../schemas/sales-visit.schema.js";
export const salesVisitRouter = Router();

salesVisitRouter.use(authenticate, requirePasswordChanged);

salesVisitRouter.get(
  "/my-day",
  requireRole("USER"),
  validate(mySalesVisitDaySchema),
  salesVisitController.getMyDay,
);

salesVisitRouter.post(
  "/",
  requireRole("USER"),
  validate(createSalesVisitSchema),
  salesVisitController.create,
);

salesVisitRouter.patch(
  "/:id",
  requireRole("USER"),
  validate(updateSalesVisitSchema),
  salesVisitController.update,
);

salesVisitRouter.delete(
  "/:id",
  requireRole("USER"),
  validate(salesVisitIdSchema),
  salesVisitController.remove,
);

salesVisitRouter.post(
  "/my-day/submit",
  requireRole("USER"),
  validate(submitSalesVisitDaySchema),
  salesVisitController.submitDay,
);
salesVisitRouter.get(
  "/",
  requireRole("ADMIN"),
  validate(listSalesVisitsSchema),
  salesVisitController.list,
);

salesVisitRouter.get(
  "/search",
  requireRole("ADMIN"),
  validate(searchSalesVisitsSchema),
  salesVisitController.search,
);

salesVisitRouter.get(
  "/firm-history",
  requireRole("ADMIN"),
  validate(salesVisitFirmHistorySchema),
  salesVisitController.firmHistory,
);
salesVisitRouter.get(
  "/team",
  requireRole("ADMIN"),
  validate(teamSalesVisitDaySchema),
  salesVisitController.getTeamDay,
);
salesVisitRouter.post(
  "/:id/read",
  requireRole("ADMIN"),
  validate(salesVisitIdSchema),
  salesVisitController.markRead,
);
