
import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";

import { pdksController } from "../modules/pdks/pdks.module.js";

export const pdksRouter = Router();

// Kullanıcı giriş ve yetki kontrolü
pdksRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("pdks:manage"),
);

// Mesai başlat
pdksRouter.post("/clock-in", pdksController.clockIn);

// Molaya çık
pdksRouter.post("/break-start", pdksController.startBreak);

// Moladan dön
pdksRouter.post("/break-end", pdksController.endBreak);

// Mesai bitir
pdksRouter.post("/clock-out", pdksController.clockOut);

// Günlük çalışma ve mola özeti
pdksRouter.get("/today", pdksController.getToday);

// Geçmiş mesai kayıtları
pdksRouter.get("/history", pdksController.getHistory);
