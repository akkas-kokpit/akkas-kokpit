import { Router } from "express";

import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { kvkUpload } from "../middlewares/kvk-upload.js";
import { validate } from "../middlewares/validate.js";
import { kvkCalendarController, kvkController } from "../modules/kvk/kvk.module.js";
import { kvkCalendarQuerySchema, listKvkFirmsSchema, renameKvkFirmSchema, saveKvkCellsSchema, seenKvkPlanSchema, submitKvkPlanSchema } from "../schemas/kvk-calendar.schema.js";
import {
  addKvkNoteSchema,
  createKvkExpertSchema,
  createKvkFirmSchema,
  kvkIdSchema,
  moveKvkFirmsSchema,
  updateKvkExpertSchema,
  updateKvkFirmSchema,
} from "../schemas/kvk.schema.js";

/** Akkaş KVK: uzmanlar yalnız kendi takvimini kullanır; KVK Yönetim yöneticilerindir. */
export const kvkRouter = Router();

kvkRouter.use(authenticate, requirePasswordChanged);

/* Takvim: uzman yalnız kendi takvimini kullanır; "kvk-calendar:view-all" olan ?uzman= ile hepsini */
const calendar = requirePermission("kvk-calendar:manage");
kvkRouter.get("/calendar", calendar, validate(kvkCalendarQuerySchema), kvkCalendarController.month);
kvkRouter.get("/calendar/firms", calendar, kvkCalendarController.searchFirms);
kvkRouter.get("/calendar/plans/unseen-count", kvkCalendarController.unseenPlans);
kvkRouter.post("/calendar/plan", calendar, validate(submitKvkPlanSchema), kvkCalendarController.submitPlan);
kvkRouter.post("/calendar/plan/seen", calendar, validate(seenKvkPlanSchema), kvkCalendarController.markSeen);
kvkRouter.put("/calendar/cells", calendar, validate(saveKvkCellsSchema), kvkCalendarController.saveCells);
kvkRouter.post("/calendar/list", calendar, validate(listKvkFirmsSchema), kvkCalendarController.addToList);
kvkRouter.patch("/calendar/list/:id", calendar, validate(renameKvkFirmSchema), kvkCalendarController.rename);
kvkRouter.delete("/calendar/list/:id", calendar, validate(kvkIdSchema), kvkCalendarController.removeFromList);
kvkRouter.post("/calendar/excel", calendar, kvkUpload, kvkCalendarController.readExcel);
kvkRouter.get("/calendar/export.xlsx", calendar, validate(kvkCalendarQuerySchema), kvkCalendarController.exportExcel);
kvkRouter.get("/calendar/export.pdf", calendar, validate(kvkCalendarQuerySchema), kvkCalendarController.exportPdf);

// Bundan sonrası KVK Yönetim sayfası
kvkRouter.use(requirePermission("kvk:manage"));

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
