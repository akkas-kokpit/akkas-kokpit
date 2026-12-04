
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


// ==========================================
// GEÇ KALMA UYARILARI
// ==========================================

// Alıcıya göre çalışır (Erkan Bey, bölüm yöneticisi); ayrı izin gerekmez.
// Her kişi yalnızca kendisine gelen uyarıları görür.
pdksRouter.get("/late-alerts/access", pdksController.lateAlertsAccess);
pdksRouter.get("/late-alerts/unseen-count", pdksController.lateAlertsUnseenCount);
pdksRouter.get("/late-alerts", pdksController.lateAlerts);
pdksRouter.post("/late-alerts/seen", pdksController.markLateAlertsSeen);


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
  "/admin/employees/:userId/month",
  requirePermission("pdks:admin"),
  pdksController.getAdminEmployeeMonth,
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
