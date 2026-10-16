import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requireRole,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { checkupController } from "../modules/checkup/checkup.module.js";
import {
  checkupIdSchema,
  createCheckupSchema,
  updateCheckupSchema,
} from "../schemas/checkup.schema.js";

export const checkupRouter = Router();

// Şimdilik tüm roller erişebilir. Yetki matrisi netleşince burası güncellenecek.
checkupRouter.use(
  authenticate,
  requirePasswordChanged,
  requireRole("ADMIN", "VEHICLE_MANAGER", "USER"),
);

checkupRouter.get("/", checkupController.list);

checkupRouter.get(
  "/:id",
  validate(checkupIdSchema),
  checkupController.get,
);

checkupRouter.post(
  "/",
  validate(createCheckupSchema),
  checkupController.create,
);

checkupRouter.put(
  "/:id",
  validate(updateCheckupSchema),
  checkupController.update,
);

// Silme şimdilik sadece Admin'e açık
checkupRouter.delete(
  "/:id",
  requireRole("ADMIN"),
  validate(checkupIdSchema),
  checkupController.remove,
);
