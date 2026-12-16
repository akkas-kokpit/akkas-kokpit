import { z } from "zod";
import type { Request, Response, NextFunction } from "express";
import { AppError } from "../errors/app-error.js";
import { Router } from "express";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { vehicleRecordController as controller } from "../modules/vehicle-record/vehicle-record.module.js";
import { prisma } from "../config/env.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { writeAudit } from "../utils/audit.js";
export const vehicleRecordRouter = Router();
const read = requirePermission("vehicle-records:view", "vehicle-records:manage");
const write = requirePermission("vehicle-records:manage");
vehicleRecordRouter.use(authenticate, requirePasswordChanged);
// Önce izin kontrolü; sonra araç varlığı. Yetkisiz kullanıcıya araç bilgisi açılmaz.
vehicleRecordRouter.use(read);

/** Araç kayıtları sekmelerinin kayıt geçmişindeki adları */
const RECORD_SECTIONS: Record<string, string> = {
  policies: "Poliçe",
  taxes: "Vergi",
  maintenances: "Bakım-Onarım",
  inspections: "Muayene",
  "toll-tags": "HGS-OGS",
  fuel: "Yakıt/UTTS",
  tires: "Lastikler",
  changes: "Lastik değişimi",
};

/**
 * Değişiklik yapan her istek başarıyla bitince işlem kaydı yazar
 * (sekme, işlem, araç plakası). Hata dönen istekler kaydedilmez.
 */
vehicleRecordRouter.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method === "GET") return next();
  res.on("finish", () => {
    if (res.statusCode >= 400) return;
    const parts = req.path.split("/").filter(Boolean); // [vehicleId, bölüm, (changes), (id)]
    const vehicleId = Number(parts[0]);
    if (!Number.isInteger(vehicleId)) return;
    const isTireChange = parts[2] === "changes";
    const sectionKey = isTireChange ? "changes" : parts[1];
    const section = sectionKey ? RECORD_SECTIONS[sectionKey] ?? sectionKey : "Araç bilgileri";
    const recordId = (isTireChange ? parts[3] : parts[2]) ?? null;
    const action =
      req.method === "DELETE"
        ? AuditAction.DELETE
        : req.method === "POST"
          ? AuditAction.CREATE
          : AuditAction.UPDATE;
    const verb = action === AuditAction.DELETE ? "silindi" : action === AuditAction.CREATE ? "eklendi" : "güncellendi";
    void (async () => {
      const vehicle = await prisma.vehicle
        .findUnique({ where: { id: vehicleId }, select: { plate: true } })
        .catch(() => null);
      await writeAudit({
        userId: req.user?.id ?? null,
        action,
        module: AuditModule.VEHICLE,
        entityId: vehicleId,
        details: `Araç kayıtları › ${section} ${verb}: ${vehicle?.plate ?? `araç #${vehicleId}`}${recordId ? ` (kayıt #${recordId})` : ""}`,
        ipAddress: req.ip,
      });
    })();
  });
  next();
});
// Bildirimler: "/:vehicleId" kontrolünden ÖNCE olmalı, yoksa "alerts" araç numarası sanılır.
vehicleRecordRouter.get("/alerts", controller.alerts);
// Yaklaşanlar sayfası: bütün araçların poliçe, vergi ve muayeneleri tek istekte
vehicleRecordRouter.get("/upcoming", controller.upcoming);
vehicleRecordRouter.use("/:vehicleId", controller.checkVehicle);
vehicleRecordRouter.get("/:vehicleId", controller.identity);
vehicleRecordRouter.patch("/:vehicleId", write, controller.updateIdentity);
vehicleRecordRouter.get("/:vehicleId/policies", controller.listvehiclePolicy);
vehicleRecordRouter.post("/:vehicleId/policies", write, controller.createvehiclePolicy);
vehicleRecordRouter.put("/:vehicleId/policies/:id", write, controller.updatevehiclePolicy);
vehicleRecordRouter.delete("/:vehicleId/policies/:id", write, controller.deletevehiclePolicy);
vehicleRecordRouter.get("/:vehicleId/taxes", controller.listvehicleTax);
vehicleRecordRouter.post("/:vehicleId/taxes", write, controller.createvehicleTax);
vehicleRecordRouter.put("/:vehicleId/taxes/:id", write, controller.updatevehicleTax);
vehicleRecordRouter.delete("/:vehicleId/taxes/:id", write, controller.deletevehicleTax);
vehicleRecordRouter.get("/:vehicleId/maintenances", controller.listvehicleMaintenance);
vehicleRecordRouter.post("/:vehicleId/maintenances", write, controller.createvehicleMaintenance);
vehicleRecordRouter.put("/:vehicleId/maintenances/:id", write, controller.updatevehicleMaintenance);
vehicleRecordRouter.delete("/:vehicleId/maintenances/:id", write, controller.deletevehicleMaintenance);
vehicleRecordRouter.get("/:vehicleId/inspections", controller.listvehicleInspection);
vehicleRecordRouter.post("/:vehicleId/inspections", write, controller.createvehicleInspection);
vehicleRecordRouter.put("/:vehicleId/inspections/:id", write, controller.updatevehicleInspection);
vehicleRecordRouter.delete("/:vehicleId/inspections/:id", write, controller.deletevehicleInspection);
vehicleRecordRouter.get("/:vehicleId/toll-tags", controller.listvehicleTollTag);
vehicleRecordRouter.post("/:vehicleId/toll-tags", write, controller.createvehicleTollTag);
vehicleRecordRouter.put("/:vehicleId/toll-tags/:id", write, controller.updatevehicleTollTag);
vehicleRecordRouter.delete("/:vehicleId/toll-tags/:id", write, controller.deletevehicleTollTag);
vehicleRecordRouter.get("/:vehicleId/fuel", controller.getFuel);
vehicleRecordRouter.put("/:vehicleId/fuel", write, controller.saveFuel);
vehicleRecordRouter.get("/:vehicleId/tires", controller.getTires);
vehicleRecordRouter.put("/:vehicleId/tires", write, controller.saveTires);
vehicleRecordRouter.post("/:vehicleId/tires/changes", write, controller.createTireChange);
vehicleRecordRouter.put("/:vehicleId/tires/changes/:id", write, controller.updateTireChange);
vehicleRecordRouter.delete("/:vehicleId/tires/changes/:id", write, controller.deleteTireChange);

vehicleRecordRouter.use((error:unknown, _req:Request, _res:Response, next:NextFunction) => {
  if(error instanceof z.ZodError) {
    next(new AppError("Gönderilen alanları kontrol edin.", {
      statusCode:422, code:"VEHICLE_RECORD_VALIDATION",
      errors:error.issues.map(issue=>({field:issue.path.join("."),message:issue.message})),
    }));
    return;
  }
  next(error);
});

