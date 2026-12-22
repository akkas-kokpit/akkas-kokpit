import { Router } from "express";

import {
    authenticate,
    requirePasswordChanged,
    requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { switchboardCallController } from "../modules/switchboard-call/switchboard-call.module.js";
import {
    callbackDoneSchema,
    createSwitchboardCallSchema,
    knownCallersSchema,
    listSwitchboardHistorySchema,
    switchboardCallIdSchema,
    updateSwitchboardCallSchema,
} from "../schemas/switchboard-call.schema.js";

/**
 * Santral aramaları: dışarıdan santrale gelen aramaların kaydı.
 * Resepsiyon ("calls:manage") kaydeder; aramanın aktarıldığı kişi "Aramalarım"da
 * görür ve geri dönüş bekleyen aramayı "Geri döndüm" ile kapatır.
 */
export const switchboardCallRouter = Router();

switchboardCallRouter.use(authenticate, requirePasswordChanged);

const reception = requirePermission("calls:manage");
const employee = switchboardCallController.requireMineAccess();

/* ---------- Çalışan: Aramalarım ---------- */
// "/mine" yolları "/:id" yollarından önce tanımlanmalı

switchboardCallRouter.get("/mine/access", switchboardCallController.mineAccess);
switchboardCallRouter.get("/mine", employee, switchboardCallController.listMine);
switchboardCallRouter.get("/mine/pending-count", employee, switchboardCallController.minePendingCount);
switchboardCallRouter.post("/mine/seen", employee, switchboardCallController.markSeen);

/* ---------- Resepsiyon ---------- */

switchboardCallRouter.get("/employees", reception, switchboardCallController.employees);
// ?date=YYYY-MM-DD: o günün aramaları (verilmezse bugün) + geri dönüş bekleyenler
switchboardCallRouter.get("/day", reception, switchboardCallController.day);
// Hafta şeridi: ?from&to (en fazla 42 gün)
switchboardCallRouter.get("/day-counts", reception, switchboardCallController.dayCounts);
switchboardCallRouter.get("/pending-count", reception, switchboardCallController.pendingCount);
switchboardCallRouter.get(
    "/history",
    reception,
    validate(listSwitchboardHistorySchema),
    switchboardCallController.history,
);
// Akşam raporları: gönderilen günlük Excel'ler
switchboardCallRouter.get("/daily-reports", reception, switchboardCallController.dailyReports);
switchboardCallRouter.get("/daily-reports/unseen", reception, switchboardCallController.unseenDailyReports);
switchboardCallRouter.post("/daily-reports/seen", reception, switchboardCallController.markDailyReportsSeen);
switchboardCallRouter.get(
    "/daily-reports/:id/file",
    reception,
    validate(switchboardCallIdSchema),
    switchboardCallController.dailyReportFile,
);
// Daha önce arayanlar: ?q=ad, telefon ya da firma
switchboardCallRouter.get(
    "/callers",
    reception,
    validate(knownCallersSchema),
    switchboardCallController.knownCallers,
);
switchboardCallRouter.post(
    "/",
    reception,
    validate(createSwitchboardCallSchema),
    switchboardCallController.create,
);
// Daha önce yazılan firmalar: ?q=firma adı
switchboardCallRouter.get(
    "/companies",
    reception,
    validate(knownCallersSchema),
    switchboardCallController.knownCompanies,
);
switchboardCallRouter.patch(
    "/:id",
    reception,
    validate(updateSwitchboardCallSchema),
    switchboardCallController.update,
);
switchboardCallRouter.delete(
    "/:id",
    reception,
    validate(switchboardCallIdSchema),
    switchboardCallController.remove,
);
// Geri dönüldü: resepsiyon ya da aramanın aktarıldığı kişi (servis kontrol eder)
switchboardCallRouter.post(
    "/:id/callback-done",
    switchboardCallController.requireMineAccess("calls:manage"),
    validate(callbackDoneSchema),
    switchboardCallController.callbackDone,
);