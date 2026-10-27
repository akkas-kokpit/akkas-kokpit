import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { vehicleController } from "../modules/vehicle/vehicle.module.js";
import {
  createVehicleSchema,
  updateVehicleSchema,
} from "../schemas/vehicle.schema.js";

export const vehicleRouter = Router();

vehicleRouter.use(authenticate, requirePasswordChanged);

// Liste atama ekranında da gerekiyor
vehicleRouter.get(
  "/",
  requirePermission("vehicles:manage", "assignments:manage"),
  vehicleController.list,
);

vehicleRouter.post(
  "/",
  requirePermission("vehicles:manage"),
  validate(createVehicleSchema),
  vehicleController.create,
);

vehicleRouter.patch(
  "/:id",
  requirePermission("vehicles:manage"),
  validate(updateVehicleSchema),
  vehicleController.update,
);
