
import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { pdksController } from "../modules/pdks/pdks.module.js";
import { pdksLocationsController } from "../controllers/pdks-locations.controller.js";
import { pdksSpecialDaysController } from "../controllers/pdks-special-days.controller.js";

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
// QR LOKASYONLARI (Hesap Yönetimi > QR Lokasyonları)
// ==========================================

pdksRouter.get("/locations", requirePermission("pdks:locations"), pdksLocationsController.list);
pdksRouter.post("/locations", requirePermission("pdks:locations"), pdksLocationsController.create);
pdksRouter.post("/locations/import-env", requirePermission("pdks:locations"), pdksLocationsController.importEnv);
pdksRouter.patch("/locations/:id", requirePermission("pdks:locations"), pdksLocationsController.update);
pdksRouter.delete("/locations/:id", requirePermission("pdks:locations"), pdksLocationsController.remove);


// ==========================================
// ÖZEL ÇALIŞMA GÜNLERİ (ÇSYS > Özel Çalışma Günleri)
// ==========================================

pdksRouter.get("/special-days", requirePermission("pdks:special-days"), pdksSpecialDaysController.list);
pdksRouter.post("/special-days", requirePermission("pdks:special-days"), pdksSpecialDaysController.create);
pdksRouter.patch("/special-days/:id", requirePermission("pdks:special-days"), pdksSpecialDaysController.update);
pdksRouter.delete("/special-days/:id", requirePermission("pdks:special-days"), pdksSpecialDaysController.remove);


// ==========================================
// GEÇ KALMA UYARILARI
// ==========================================

// "pdks:late-alerts" izni controller'da kontrol edilir (izni olmayana
// access false, rozet 0, liste 403).
pdksRouter.get("/late-alerts/access", pdksController.lateAlertsAccess);
pdksRouter.get("/late-alerts/unseen-count", pdksController.lateAlertsUnseenCount);
pdksRouter.get("/late-alerts/arrivals", pdksController.lateArrivals);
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
  "/admin/calendar",
  requirePermission("pdks:admin"),
  pdksController.getAdminCalendar,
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

// Yaklaşan özel çalışma günlerim (ör. cumartesi mesaisi)
pdksRouter.get("/special-days/mine", pdksSpecialDaysController.mine);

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
