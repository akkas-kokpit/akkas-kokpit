import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { assignmentController } from "../modules/assignment/assignment.module.js";
import {
  assignmentIdSchema,
  cancelAssignmentSchema,
  createAssignmentSchema,
  endAssignmentSchema,
  listAssignmentsSchema,
  updateAssignmentSchema,
  getAssignmentManagerNoteSchema,
} from "../schemas/assignment.schema.js";

export const assignmentRouter = Router();

assignmentRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("assignments:manage"),
);

assignmentRouter.get(
  "/",
  validate(listAssignmentsSchema),
  assignmentController.list,
);

// Seçilen güne ait yönetici notunu getir
assignmentRouter.get(
  "/:id/manager-note",
  validate(getAssignmentManagerNoteSchema),
  assignmentController.getManagerNote,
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

// Başlamamış atamayı iptal et (kayıt silinmez)
assignmentRouter.post(
  "/:id/cancel",
  validate(cancelAssignmentSchema),
  assignmentController.cancel,
);

// Devam eden atamayı şimdi bitir
assignmentRouter.post(
  "/:id/end",
  validate(endAssignmentSchema),
  assignmentController.end,
);

// Eski uç: ekran güncellenene kadar duruyor, artık hiçbir şey silmiyor
assignmentRouter.delete(
  "/:id",
  validate(assignmentIdSchema),
  assignmentController.remove,
);
