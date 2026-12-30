import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { isgCalendarUpload } from "../middlewares/isg-calendar-upload.js";
import { validate } from "../middlewares/validate.js";
import { isgController } from "../modules/isg/isg.module.js";
import {
  addIsgCheckNoteSchema,
  updateIsgCheckNoteSchema,
  assignIsgFirmsSchema,
  restoreIsgFirmsSchema,
  setIsgNicknameSchema,
  setIsgPhysicianSchema,
  answerIsgFirmMatchSchema,
  linkIsgFirmSchema,
  copyIsgMonthSchema,
  importIsgCalendarSchema,
  undoIsgImportSchema,
  moveIsgDaySchema,
  createIsgEntrySchema,
  createIsgFirmsSchema,
  isgCalendarSchema,
  isgIdSchema,
  isgMonthQuerySchema,
  saveIsgDayNoteSchema,
  submitIsgPlanSchema,
  updateIsgEntrySchema,
  updateIsgFirmSchema,
} from "../schemas/isg.schema.js";

/**
 * İSG: uzman firmaları ve aylık ziyaret takvimi.
 * Kim neyi görür, kimin kaydını düzenler: services/isg.service.ts
 */
export const isgRouter = Router();

isgRouter.use(authenticate, requirePasswordChanged);

// Firmalar: iki sayfadan birinin ya da "Bütün uzmanlar" izninin olması yeter
// (takvim sayfası da firmaları okur ve oradan firma eklenebilir)
const firms = requirePermission("isg-firms:manage", "isg-calendar:manage", "isg:view-all");
const calendar = requirePermission("isg-calendar:manage", "isg:view-all");

isgRouter.get("/experts", firms, isgController.experts);
// Yönetici: uzman listesinde olmayan kişiyi adıyla arama
isgRouter.get("/people", firms, isgController.searchPeople);

/* ---------- Firmalar ---------- */
isgRouter.get("/firms", firms, isgController.listFirms);
isgRouter.get("/firms/search", firms, isgController.searchFirms);
// Uzmanın kendi listesi: atamadan ayrıdır, başka uzmanın firması da eklenebilir
isgRouter.post("/firms/:id/list", firms, validate(isgIdSchema), isgController.addToList);
isgRouter.delete("/firms/:id/list", firms, validate(isgIdSchema), isgController.removeFromList);
// Atamayı kaldır
isgRouter.put("/firms/:id/nickname", firms, validate(setIsgNicknameSchema), isgController.setNickname);
isgRouter.post("/firms/:id/release", requirePermission("isg-firms:assign"), validate(isgIdSchema), isgController.releaseFirm);
// Uzmanın eklediği firma = Kokpit'ten gelen firma: öneriler, cevap ve elle eşleştirme
isgRouter.get("/firm-matches", firms, isgController.listMatches);
isgRouter.post("/firm-matches/:id/answer", firms, validate(answerIsgFirmMatchSchema), isgController.answerMatch);
isgRouter.post("/firms/:id/link", firms, validate(linkIsgFirmSchema), isgController.linkFirm);
// Yönetici: toplu atama ve Kokpit'teki OSGB birimli firmaları aktarma
isgRouter.post(
  "/firms/assign",
  requirePermission("isg-firms:assign"),
  validate(assignIsgFirmsSchema),
  isgController.assignFirms,
);
// Giden uzman: firma onun listesine eklenir, atama değişmez
isgRouter.post(
  "/firms/visitor",
  requirePermission("isg-firms:assign"),
  validate(assignIsgFirmsSchema),
  isgController.setVisitor,
);
isgRouter.post("/firms/physician", firms, validate(setIsgPhysicianSchema), isgController.setPhysician);
// Son atama / giden uzman / hekim değişikliğini geri al; izin serviste alana göre bakılır
isgRouter.post("/firms/restore", firms, validate(restoreIsgFirmsSchema), isgController.restoreFirms);
isgRouter.get("/firms/osgb-import", requirePermission("isg:view-all"), isgController.osgbImportPreview);
isgRouter.post("/firms/osgb-import", requirePermission("isg:view-all"), isgController.importOsgbFirms);
isgRouter.post("/firms", firms, validate(createIsgFirmsSchema), isgController.createFirms);
isgRouter.patch("/firms/:id", firms, validate(updateIsgFirmSchema), isgController.updateFirm);
isgRouter.delete("/firms/:id", firms, validate(isgIdSchema), isgController.deleteFirm);

/* ---------- Takvim ---------- */
isgRouter.get("/calendar", calendar, validate(isgCalendarSchema), isgController.calendar);
isgRouter.post(
  "/calendar/copy-previous",
  calendar,
  validate(copyIsgMonthSchema),
  isgController.copyMonth,
);
// Uzmanın Excel programını takvime aktar: seçimler gelmezse yalnız önizleme döner
isgRouter.post(
  "/calendar/import",
  calendar,
  isgCalendarUpload,
  validate(importIsgCalendarSchema),
  isgController.importCalendar,
);
isgRouter.post("/calendar/import/undo", calendar, validate(undoIsgImportSchema), isgController.undoImport);
isgRouter.put("/calendar/day-notes", calendar, validate(saveIsgDayNoteSchema), isgController.saveDayNote);
// Yönetici: bir uzmanın gününü başka uzmana / güne taşı
isgRouter.post("/calendar/move-day", calendar, validate(moveIsgDaySchema), isgController.moveDay);
// Kontrol tablolarına elle yazılan satırlar
isgRouter.post("/check-notes", calendar, validate(addIsgCheckNoteSchema), isgController.addCheckNote);
isgRouter.patch("/check-notes/:id", calendar, validate(updateIsgCheckNoteSchema), isgController.updateCheckNote);
isgRouter.delete("/check-notes/:id", calendar, validate(isgIdSchema), isgController.deleteCheckNote);
isgRouter.post("/entries", calendar, validate(createIsgEntrySchema), isgController.createEntry);
isgRouter.patch("/entries/:id", calendar, validate(updateIsgEntrySchema), isgController.updateEntry);
isgRouter.delete("/entries/:id", calendar, validate(isgIdSchema), isgController.deleteEntry);

/* ---------- Plan gönderimi ve Plan Takibi (yönetici) ---------- */
const viewAll = requirePermission("isg:view-all");

isgRouter.post("/plans/submit", calendar, validate(submitIsgPlanSchema), isgController.submitPlan);
isgRouter.get("/calendar/export.pdf", calendar, validate(isgMonthQuerySchema), isgController.exportPdf);
isgRouter.get(
  "/calendar/export.xlsx",
  calendar,
  validate(isgMonthQuerySchema),
  isgController.exportExcel,
);
// Menü rozeti: herkes sorabilir, yönetici değilse 0 döner
isgRouter.get("/plans/unseen-count", isgController.unseenCount);
isgRouter.get("/plans/overview", viewAll, validate(isgMonthQuerySchema), isgController.overview);
isgRouter.get("/plans/firms", viewAll, validate(isgMonthQuerySchema), isgController.firmsOverview);
isgRouter.post("/plans/:id/seen", viewAll, validate(isgIdSchema), isgController.markSeen);
