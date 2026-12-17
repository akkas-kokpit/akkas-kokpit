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
  updateReturnHoldSchema,
  listServiceHoldsSchema,
  createServiceHoldSchema,
  serviceHoldIdSchema,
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

// Servis kayıtları (tamir, bakım, muayene): bu sürede araç atanamaz
assignmentRouter.get(
  "/service-holds",
  validate(listServiceHoldsSchema),
  assignmentController.listServiceHolds,
);
assignmentRouter.post(
  "/service-holds",
  validate(createServiceHoldSchema),
  assignmentController.createServiceHold,
);
// "Servisten döndü"
assignmentRouter.post(
  "/service-holds/:id/end",
  validate(serviceHoldIdSchema),
  assignmentController.endServiceHold,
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

// Devam eden atamayı şimdi bitir (sabit araçta geçici ya da tamamen geri al)
assignmentRouter.post(
  "/:id/end",
  validate(endAssignmentSchema),
  assignmentController.end,
);

// Geçici geri alınan aracın bekleyen dönüş kaydı: "Şimdi sahibine döndür"
assignmentRouter.post(
  "/:id/start-now",
  validate(assignmentIdSchema),
  assignmentController.startNow,
);

// Bekleyen dönüş kaydı: dönüş günü, açıklama, "araç kullanılamaz" değiştir
assignmentRouter.patch(
  "/:id/return-hold",
  validate(updateReturnHoldSchema),
  assignmentController.updateReturnHold,
);

// Eski uç: ekran güncellenene kadar duruyor, artık hiçbir şey silmiyor
assignmentRouter.delete(
  "/:id",
  validate(assignmentIdSchema),
  assignmentController.remove,
);