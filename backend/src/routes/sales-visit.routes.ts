import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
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
  requirePermission("sales-visits:write"),
  validate(mySalesVisitDaySchema),
  salesVisitController.getMyDay,
);

salesVisitRouter.post(
  "/",
  requirePermission("sales-visits:write"),
  validate(createSalesVisitSchema),
  salesVisitController.create,
);

salesVisitRouter.patch(
  "/:id",
  requirePermission("sales-visits:write"),
  validate(updateSalesVisitSchema),
  salesVisitController.update,
);

salesVisitRouter.delete(
  "/:id",
  requirePermission("sales-visits:write"),
  validate(salesVisitIdSchema),
  salesVisitController.remove,
);

salesVisitRouter.post(
  "/my-day/submit",
  requirePermission("sales-visits:write"),
  validate(submitSalesVisitDaySchema),
  salesVisitController.submitDay,
);
salesVisitRouter.get(
  "/",
  requirePermission("sales-visits:view-all"),
  validate(listSalesVisitsSchema),
  salesVisitController.list,
);

salesVisitRouter.get(
  "/unread-count",
  requirePermission("sales-visits:view-all"),
  salesVisitController.getUnreadCount,
);

salesVisitRouter.get(
  "/search",
  requirePermission("sales-visits:view-all"),
  validate(searchSalesVisitsSchema),
  salesVisitController.search,
);

salesVisitRouter.get(
  "/firm-history",
  requirePermission("sales-visits:view-all"),
  validate(salesVisitFirmHistorySchema),
  salesVisitController.firmHistory,
);
salesVisitRouter.get(
  "/team",
  requirePermission("sales-visits:view-all"),
  validate(teamSalesVisitDaySchema),
  salesVisitController.getTeamDay,
);
salesVisitRouter.post(
  "/:id/read",
  requirePermission("sales-visits:view-all"),
  validate(salesVisitIdSchema),
  salesVisitController.markRead,
);
