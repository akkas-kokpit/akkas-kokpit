import { Router } from "express";

import {
    authenticate,
    requirePasswordChanged,
    requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { vehicleRequestController } from "../modules/vehicle-request/vehicle-request.module.js";
import {
    createVehicleRequestSchema,
    listVehicleRequestsSchema,
    rejectVehicleRequestSchema,
    vehicleRequestIdSchema,
} from "../schemas/vehicle-request.schema.js";

export const vehicleRequestRouter = Router();

vehicleRequestRouter.use(authenticate, requirePasswordChanged);

/* ---------- Çalışan: "Araç Taleplerim" izni olan talep açar ---------- */

const anyone = requirePermission("my-vehicle-requests:view");

vehicleRequestRouter.get("/mine", anyone, vehicleRequestController.listMine);
vehicleRequestRouter.get("/mine/unseen-count", anyone, vehicleRequestController.unseenCount);
// "Araç taleplerim" açılınca sonuçlar görüldü sayılır
vehicleRequestRouter.post("/mine/seen", anyone, vehicleRequestController.markSeen);

vehicleRequestRouter.post(
    "/",
    anyone,
    validate(createVehicleRequestSchema),
    vehicleRequestController.create,
);

// Bekleyen talebi geri çek (sadece kendi talebi)
vehicleRequestRouter.post(
    "/:id/cancel",
    anyone,
    validate(vehicleRequestIdSchema),
    vehicleRequestController.cancel,
);

/* ---------- Yönetici: gelen araç talepleri ---------- */
// Atama POST /api/assignments ile yapılır (vehicleRequestId gönderilerek)

const manager = requirePermission("vehicle-requests:manage");

vehicleRequestRouter.get("/pending-count", manager, vehicleRequestController.pendingCount);

vehicleRequestRouter.get(
    "/",
    manager,
    validate(listVehicleRequestsSchema),
    vehicleRequestController.list,
);

vehicleRequestRouter.get(
    "/:id",
    manager,
    validate(vehicleRequestIdSchema),
    vehicleRequestController.getById,
);

vehicleRequestRouter.post(
    "/:id/reject",
    manager,
    validate(rejectVehicleRequestSchema),
    vehicleRequestController.reject,
);