
import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { pdksController } from "../modules/pdks/pdks.module.js";

export const pdksRouter = Router();


// ==========================================
// ORTAK KİMLİK DOĞRULAMA
// ==========================================

// Tüm PDKS API isteklerinde kullanıcı oturumu
// ve parola değişikliği kontrol edilir.
pdksRouter.use(
  authenticate,
  requirePasswordChanged,
);

pdksRouter.get("/overtime", requirePermission("pdks:manage"), pdksController.getOvertime);
pdksRouter.post("/overtime", requirePermission("pdks:manage"), pdksController.requestOvertime);
pdksRouter.get("/overtime/requests", requirePermission("pdks:admin"), pdksController.getOvertimeRequests);
pdksRouter.post("/overtime/start", requirePermission("pdks:manage"), pdksController.startOvertime);
pdksRouter.post("/overtime/:id/decision", requirePermission("pdks:admin"), pdksController.decideOvertime);

// ==========================================
// PDKS ADMIN ENDPOINT'LERİ
// ==========================================

// Admin: Personellerin günlük mesai durumları
// Sadece pdks:admin yetkisi olanlar erişebilir.
pdksRouter.get(
  "/admin/employees",
  requirePermission("pdks:admin"),
  pdksController.getAdminEmployees,
);

pdksRouter.get(
  "/admin/employees/:userId/today",
  requirePermission("pdks:admin"),
  pdksController.getAdminEmployeeToday,
);

// ==========================================
// PERSONEL PDKS YETKİ KONTROLÜ
// ==========================================

// Aşağıdaki tüm personel endpoint'leri
// pdks:manage yetkisi gerektirir.
pdksRouter.use(
  requirePermission("pdks:manage"),
);

// ==========================================
// PERSONEL PDKS ENDPOINT'LERİ
// ==========================================

pdksRouter.post("/qr-scan", pdksController.scanQr);

// Mesai başlat
pdksRouter.post(
  "/clock-in",
  pdksController.clockIn,
);

pdksRouter.post("/presence", pdksController.recordPresence);

// Molaya çık
pdksRouter.post(
  "/break-start",
  pdksController.startBreak,
);

// Moladan dön
pdksRouter.post(
  "/break-end",
  pdksController.endBreak,
);

// Mesai bitir
pdksRouter.post(
  "/clock-out",
  pdksController.clockOut,
);

// Günlük çalışma ve mola özeti
pdksRouter.get(
  "/today",
  pdksController.getToday,
);

// Geçmiş mesai kayıtları
pdksRouter.get(
  "/history",
  pdksController.getHistory,
);
