import { z } from "zod";
import type { Request, Response, NextFunction } from "express";
import { AppError } from "../errors/app-error.js";
import { Router } from "express";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { vehicleRecordController as controller } from "../modules/vehicle-record/vehicle-record.module.js";
export const vehicleRecordRouter = Router();
const read = requirePermission("vehicle-records:view", "vehicle-records:manage");
const write = requirePermission("vehicle-records:manage");
vehicleRecordRouter.use(authenticate, requirePasswordChanged);
// Önce izin kontrolü; sonra araç varlığı. Yetkisiz kullanıcıya araç bilgisi açılmaz.
vehicleRecordRouter.use(read);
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

