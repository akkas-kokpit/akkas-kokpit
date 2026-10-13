import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requireRole,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { assignmentController } from "../modules/assignment/assignment.module.js";
import {
  assignmentIdSchema,
  createAssignmentSchema,
  listAssignmentsSchema,
  updateAssignmentSchema,
} from "../schemas/assignment.schema.js";

export const assignmentRouter = Router();

assignmentRouter.use(
  authenticate,
  requirePasswordChanged,
  requireRole("ADMIN", "VEHICLE_MANAGER"),
);

assignmentRouter.get(
  "/",
  validate(listAssignmentsSchema),
  assignmentController.list,
);

assignmentRouter.post(
  "/",
  validate(createAssignmentSchema),
  assignmentController.create,
);

assignmentRouter.patch(
  "/:id",
  validate(updateAssignmentSchema),
  assignmentController.update,
);

assignmentRouter.delete(
  "/:id",
  validate(assignmentIdSchema),
  assignmentController.remove,
);
