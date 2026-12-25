import { Router } from "express";

import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { kvkUpload } from "../middlewares/kvk-upload.js";
import { validate } from "../middlewares/validate.js";
import { kvkController } from "../modules/kvk/kvk.module.js";
import {
  addKvkNoteSchema,
  createKvkExpertSchema,
  createKvkFirmSchema,
  kvkIdSchema,
  moveKvkFirmsSchema,
  updateKvkExpertSchema,
  updateKvkFirmSchema,
} from "../schemas/kvk.schema.js";

/** KVK Yönetim Paneli: tek izin, yalnız KVK yöneticileri. KVK uzmanları kullanmaz. */
export const kvkRouter = Router();

kvkRouter.use(authenticate, requirePasswordChanged, requirePermission("kvk:manage"));

kvkRouter.get("/", kvkController.overview);
kvkRouter.get("/customers", kvkController.searchCustomers);

kvkRouter.get("/firms", kvkController.sheet);
kvkRouter.post("/firms", validate(createKvkFirmSchema), kvkController.createFirm);
kvkRouter.post("/firms/move", validate(moveKvkFirmsSchema), kvkController.moveFirms);
kvkRouter.get("/firms/:id", validate(kvkIdSchema), kvkController.detail);
kvkRouter.patch("/firms/:id", validate(updateKvkFirmSchema), kvkController.updateFirm);
kvkRouter.post("/firms/:id/notes", validate(addKvkNoteSchema), kvkController.addNote);
kvkRouter.delete("/notes/:id", validate(kvkIdSchema), kvkController.deleteNote);

kvkRouter.post("/experts", validate(createKvkExpertSchema), kvkController.createExpert);
kvkRouter.patch("/experts/:id", validate(updateKvkExpertSchema), kvkController.updateExpert);

// Önce ?onizleme=1 ile ne olacağı gösterilir, onaylanınca aynı dosya tekrar gönderilir
kvkRouter.post("/import", kvkUpload, kvkController.importExcel);
