import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requireRole,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { vehicleController } from "../modules/vehicle/vehicle.module.js";
import {
  createVehicleSchema,
  updateVehicleSchema,
} from "../schemas/vehicle.schema.js";

export const vehicleRouter = Router();

vehicleRouter.use(
  authenticate,
  requirePasswordChanged,
  requireRole("ADMIN", "VEHICLE_MANAGER"),
);

vehicleRouter.get("/", vehicleController.list);

vehicleRouter.post(
  "/",
  validate(createVehicleSchema),
  vehicleController.create,
);

vehicleRouter.patch(
  "/:id",
  validate(updateVehicleSchema),
  vehicleController.update,
);
