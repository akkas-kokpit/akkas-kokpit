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
    createOutgoingSchema,
    createPackageTypeSchema,
    deliverShipmentSchema,
    forwardShipmentSchema,
    listShipmentHistorySchema,
    updateCarrierSchema,
    updateGeneralSettingsSchema,
    updatePackageTypeSchema,
    updateShipmentSchema,
} from "../schemas/shipment.schema.js";

export const shipmentRouter = Router();

shipmentRouter.use(authenticate, requirePasswordChanged);

const reception = requirePermission("shipments:manage");
const employee = requirePermission("my-shipments:view");
const settings = requirePermission("shipments:settings");

/* ---------- Formlardaki seçenekler: kargo firması, paket türü, lokasyon ---------- */

shipmentRouter.get(
    "/options",
    requirePermission("shipments:manage", "my-shipments:view", "shipments:settings"),
    shipmentController.options,
);

/* ---------- Çalışan: Kargolarım ---------- */
// "/mine" yolları "/:id" yollarından önce tanımlanmalı

shipmentRouter.get("/mine", employee, shipmentController.listMine);
shipmentRouter.get("/mine/unseen-count", employee, shipmentController.unseenCount);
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
shipmentRouter.get("/open", reception, shipmentController.open);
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