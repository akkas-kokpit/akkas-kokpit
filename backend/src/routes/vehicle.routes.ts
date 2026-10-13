import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requireRole,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { vehicleController } from "../modules/vehicle/vehicle.module.js";
import {
  assignVehicleSchema,
  createVehicleSchema,
  vehicleIdSchema,
} from "../schemas/vehicle.schema.js";

export const vehicleRouter = Router();

vehicleRouter.use(
  authenticate,
  requirePasswordChanged,
  requireRole("ADMIN", "VEHICLE_MANAGER"),
);

vehicleRouter.get("/", vehicleController.list);

vehicleRouter.get("/assignable-users", vehicleController.listAssignableUsers);

vehicleRouter.post(
  "/",
  validate(createVehicleSchema),
  vehicleController.create,
);

vehicleRouter.put(
  "/:id/assignment",
  validate(assignVehicleSchema),
  vehicleController.assign,
);

vehicleRouter.delete(
  "/:id/assignment",
  validate(vehicleIdSchema),
  vehicleController.unassign,
);
