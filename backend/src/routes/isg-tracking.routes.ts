import { Router } from "express";

import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { isgTrackingUpload } from "../middlewares/isg-tracking-upload.js";
import { validate } from "../middlewares/validate.js";
import { isgTrackingController as c } from "../modules/isg-tracking/isg-tracking.module.js";
import {
    createIsgCalibrationSchema,
    createIsgInsuranceSchema,
    createIsgMachineSchema,
    createIsgMaintenanceSchema,
    createIsgPeriodicControlSchema,
    createIsgTrainingSchema,
    createIsgTrainingTypeSchema,
    exportIsgTrackingSchema,
    isgTrackingFileSchema,
    isgTrackingIdSchema,
    updateIsgCalibrationSchema,
    updateIsgInsuranceSchema,
    updateIsgMachineSchema,
    updateIsgMaintenanceSchema,
    updateIsgPeriodicControlSchema,
    updateIsgTrainingSchema,
    updateIsgTrainingTypeSchema,
} from "../schemas/isg-tracking.schema.js";

/**
 * İSG Takip: personel eğitimleri, makineler, bakım ve kalibrasyon.
 * Erişim yalnızca Yetkilendirme'deki izinlerle:
 * görüntüleme isg-tracking:view, kayıt girme ve dosya yükleme isg-tracking:manage
 */
export const isgTrackingRouter = Router();

isgTrackingRouter.use(authenticate, requirePasswordChanged);

const view = requirePermission("isg-tracking:view");
const manage = requirePermission("isg-tracking:manage");

/* ---------------------------------- Kişiler --------------------------------- */

isgTrackingRouter.get("/people", view, c.listPeople);

/* ------------------------------- Eğitim türleri ------------------------------ */

isgTrackingRouter.get("/training-types", view, c.listTrainingTypes);
isgTrackingRouter.post("/training-types", view, manage, validate(createIsgTrainingTypeSchema), c.createTrainingType);
isgTrackingRouter.patch(
    "/training-types/:id",
    view,
    manage,
    validate(updateIsgTrainingTypeSchema),
    c.updateTrainingType,
);

/* --------------------------------- Eğitimler -------------------------------- */

isgTrackingRouter.get("/trainings", view, c.listTrainings);
isgTrackingRouter.post("/trainings", view, manage, validate(createIsgTrainingSchema), c.createTraining);
isgTrackingRouter.patch("/trainings/:id", view, manage, validate(updateIsgTrainingSchema), c.updateTraining);
isgTrackingRouter.delete("/trainings/:id", view, manage, validate(isgTrackingIdSchema), c.deleteTraining);

/* --------------------------------- Makineler -------------------------------- */

isgTrackingRouter.get("/machines", view, c.listMachines);
isgTrackingRouter.post("/machines", view, manage, validate(createIsgMachineSchema), c.createMachine);
isgTrackingRouter.patch("/machines/:id", view, manage, validate(updateIsgMachineSchema), c.updateMachine);
isgTrackingRouter.post(
    "/machines/:id/maintenances",
    view,
    manage,
    validate(createIsgMaintenanceSchema),
    c.createMaintenance,
);
isgTrackingRouter.post(
    "/machines/:id/calibrations",
    view,
    manage,
    validate(createIsgCalibrationSchema),
    c.createCalibration,
);
isgTrackingRouter.post(
    "/machines/:id/periodic-controls",
    view,
    manage,
    validate(createIsgPeriodicControlSchema),
    c.createPeriodicControl,
);
isgTrackingRouter.post("/machines/:id/insurances", view, manage, validate(createIsgInsuranceSchema), c.createInsurance);

/* -------------------- Bakım, kalibrasyon, periyodik kontrol -------------------- */

isgTrackingRouter.patch("/maintenances/:id", view, manage, validate(updateIsgMaintenanceSchema), c.updateMaintenance);
isgTrackingRouter.delete("/maintenances/:id", view, manage, validate(isgTrackingIdSchema), c.deleteMaintenance);
isgTrackingRouter.patch("/calibrations/:id", view, manage, validate(updateIsgCalibrationSchema), c.updateCalibration);
isgTrackingRouter.delete("/calibrations/:id", view, manage, validate(isgTrackingIdSchema), c.deleteCalibration);
isgTrackingRouter.patch(
    "/periodic-controls/:id",
    view,
    manage,
    validate(updateIsgPeriodicControlSchema),
    c.updatePeriodicControl,
);
isgTrackingRouter.delete("/periodic-controls/:id", view, manage, validate(isgTrackingIdSchema), c.deletePeriodicControl);

/* ---------------------------------- Sigorta --------------------------------- */

isgTrackingRouter.patch("/insurances/:id", view, manage, validate(updateIsgInsuranceSchema), c.updateInsurance);
isgTrackingRouter.delete("/insurances/:id", view, manage, validate(isgTrackingIdSchema), c.deleteInsurance);

/* --------------------------------- Dosyalar --------------------------------- */
/* kind: trainings | machines | maintenances | calibrations | periodic-controls | insurances.
   Yetki ve parametre kontrolü dosya yüklemeden önce yapılır. */

isgTrackingRouter.post(
    "/files/:kind/:id",
    view,
    manage,
    validate(isgTrackingFileSchema),
    isgTrackingUpload,
    c.uploadFile,
);
isgTrackingRouter.get("/files/:kind/:id", view, validate(isgTrackingFileSchema), c.downloadFile);

/* ----------------------------------- Excel ---------------------------------- */

isgTrackingRouter.get("/export", view, validate(exportIsgTrackingSchema), c.exportExcel);
