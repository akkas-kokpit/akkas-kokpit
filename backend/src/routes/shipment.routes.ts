import { Router } from "express";

import {
    authenticate,
    requirePasswordChanged,
    requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { shipmentController } from "../modules/shipment/shipment.module.js";
import {
    closeShipmentSchema,
    createCarrierSchema,
    createIncomingSchema,
    createMyOutgoingSchema,
    createOutgoingSchema,
    createPackageTypeSchema,
    deliverShipmentSchema,
    forwardShipmentSchema,
    listShipmentHistorySchema,
    shipmentIdSchema,
    updateCarrierSchema,
    updateGeneralSettingsSchema,
    updatePackageTypeSchema,
    updateShipmentSchema,
} from "../schemas/shipment.schema.js";

export const shipmentRouter = Router();

shipmentRouter.use(authenticate, requirePasswordChanged);

const reception = requirePermission("shipments:manage");
// Kargolarım: izni olan ya da adına en az bir kargo kaydı olan kişi
const employee = shipmentController.requireMineAccess();
const settings = requirePermission("shipments:settings");

/* ---------- Formlardaki seçenekler: kargo firması, paket türü, lokasyon ---------- */

shipmentRouter.get(
    "/options",
    shipmentController.requireMineAccess("shipments:manage", "shipments:settings"),
    shipmentController.options,
);

/* ---------- Çalışan: Kargolarım ---------- */
// "/mine" yolları "/:id" yollarından önce tanımlanmalı

// Menü için: "Kargolarım" görünsün mü (izin ya da adına kargo kaydı); herkes sorabilir
shipmentRouter.get("/mine/access", shipmentController.mineAccess);
shipmentRouter.get("/mine", employee, shipmentController.listMine);
shipmentRouter.get("/mine/unseen-count", employee, shipmentController.unseenCount);
// Çalışan kendi adına giden kargo girer (resepsiyonun Giden listesine düşer)
shipmentRouter.post(
    "/mine/outgoing",
    employee,
    validate(createMyOutgoingSchema),
    shipmentController.createMyOutgoing,
);
// "Kargolarım" açılınca gelen kargolar görüldü sayılır
shipmentRouter.post("/mine/seen", employee, shipmentController.markSeen);

/* ---------- Ayarlar ---------- */

shipmentRouter.get("/settings", settings, shipmentController.settings);
shipmentRouter.patch(
    "/settings/general",
    settings,
    validate(updateGeneralSettingsSchema),
    shipmentController.updateGeneral,
);
shipmentRouter.post(
    "/settings/carriers",
    settings,
    validate(createCarrierSchema),
    shipmentController.createCarrier,
);
shipmentRouter.patch(
    "/settings/carriers/:id",
    settings,
    validate(updateCarrierSchema),
    shipmentController.updateCarrier,
);
shipmentRouter.post(
    "/settings/package-types",
    settings,
    validate(createPackageTypeSchema),
    shipmentController.createPackageType,
);
shipmentRouter.patch(
    "/settings/package-types/:id",
    settings,
    validate(updatePackageTypeSchema),
    shipmentController.updatePackageType,
);

/* ---------- Resepsiyon: Kargolar ---------- */

shipmentRouter.get("/employees", reception, shipmentController.employees);
// ?date=YYYY-MM-DD: o günde kapananlar (verilmezse bugün); açıklar her zaman gelir
shipmentRouter.get("/open", reception, shipmentController.open);
// Hafta şeridi: ?from&to (en fazla 42 gün), gün gün kaydedilen kargo sayısı
shipmentRouter.get("/day-counts", reception, shipmentController.dayCounts);
shipmentRouter.get("/waiting-count", reception, shipmentController.waitingCount);
shipmentRouter.get(
    "/history",
    reception,
    validate(listShipmentHistorySchema),
    shipmentController.history,
);
shipmentRouter.post(
    "/incoming",
    reception,
    validate(createIncomingSchema),
    shipmentController.createIncoming,
);
shipmentRouter.post(
    "/outgoing",
    reception,
    validate(createOutgoingSchema),
    shipmentController.createOutgoing,
);
shipmentRouter.patch("/:id", reception, validate(updateShipmentSchema), shipmentController.update);
// Yanlış girilen kayıt: yalnızca açıkken (bekleyen gelen, yoldaki giden) silinir
shipmentRouter.delete("/:id", reception, validate(shipmentIdSchema), shipmentController.remove);
shipmentRouter.post(
    "/:id/deliver",
    reception,
    validate(deliverShipmentSchema),
    shipmentController.deliver,
);
shipmentRouter.post(
    "/:id/forward",
    reception,
    validate(forwardShipmentSchema),
    shipmentController.forward,
);
shipmentRouter.post(
    "/:id/return",
    reception,
    validate(closeShipmentSchema),
    shipmentController.markReturned,
);
shipmentRouter.post(
    "/:id/cancel",
    reception,
    validate(closeShipmentSchema),
    shipmentController.cancel,
);