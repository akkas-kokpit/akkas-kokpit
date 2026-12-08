import { Router } from "express";

import {
    authenticate,
    requirePasswordChanged,
    requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { visitorController } from "../modules/visitor/visitor.module.js";
import {
    checkInVisitSchema,
    createLocationSchema,
    createMyVisitSchema,
    createPurposeSchema,
    createRoomSchema,
    createVisitSchema,
    listVisitHistorySchema,
    roomBookingsSchema,
    updateLocationSchema,
    updatePurposeSchema,
    updateRoomSchema,
    updateVisitSchema,
    visitIdSchema,
} from "../schemas/visitor.schema.js";

export const visitorRouter = Router();

visitorRouter.use(authenticate, requirePasswordChanged);

const reception = requirePermission("visitors:manage");
// Ziyaretçilerim: izni olan ya da adına en az bir ziyaret kaydı olan kişi
const employee = visitorController.requireMineAccess();
const settings = requirePermission("visitors:settings");

/* ---------- Formlardaki seçenekler: lokasyon, oda, amaç ---------- */

visitorRouter.get(
    "/options",
    visitorController.requireMineAccess("visitors:manage", "visitors:settings"),
    visitorController.options,
);

/* ---------- Çalışan: Ziyaretçilerim ---------- */
// "/mine" yolları "/:id" yollarından önce tanımlanmalı

// Menü için: "Ziyaretçilerim" görünsün mü (izin ya da adına ziyaret kaydı); herkes sorabilir
visitorRouter.get("/mine/access", visitorController.mineAccess);
visitorRouter.get("/mine", employee, visitorController.listMine);
visitorRouter.get("/mine/unseen-count", employee, visitorController.unseenCount);
visitorRouter.get(
    "/mine/room-bookings",
    employee,
    validate(roomBookingsSchema),
    visitorController.myRoomBookings,
);
// "Ziyaretçilerim" açılınca gelen ziyaretçiler görüldü sayılır
visitorRouter.post("/mine/seen", employee, visitorController.markSeen);
visitorRouter.post(
    "/mine",
    employee,
    validate(createMyVisitSchema),
    visitorController.createMine,
);
visitorRouter.post(
    "/mine/:id/cancel",
    employee,
    validate(visitIdSchema),
    visitorController.cancelMine,
);

/* ---------- Ayarlar ---------- */

visitorRouter.get("/settings", settings, visitorController.settings);
visitorRouter.post(
    "/settings/locations",
    settings,
    validate(createLocationSchema),
    visitorController.createLocation,
);
visitorRouter.patch(
    "/settings/locations/:id",
    settings,
    validate(updateLocationSchema),
    visitorController.updateLocation,
);
visitorRouter.post(
    "/settings/rooms",
    settings,
    validate(createRoomSchema),
    visitorController.createRoom,
);
visitorRouter.patch(
    "/settings/rooms/:id",
    settings,
    validate(updateRoomSchema),
    visitorController.updateRoom,
);
visitorRouter.post(
    "/settings/purposes",
    settings,
    validate(createPurposeSchema),
    visitorController.createPurpose,
);
visitorRouter.patch(
    "/settings/purposes/:id",
    settings,
    validate(updatePurposeSchema),
    visitorController.updatePurpose,
);

/* ---------- Resepsiyon: Ziyaretçiler ---------- */

visitorRouter.get("/hosts", reception, visitorController.hosts);
visitorRouter.get("/today", reception, visitorController.today);
visitorRouter.get("/expected-count", reception, visitorController.expectedCount);
visitorRouter.get(
    "/room-bookings",
    reception,
    validate(roomBookingsSchema),
    visitorController.roomBookings,
);
visitorRouter.get(
    "/history",
    reception,
    validate(listVisitHistorySchema),
    visitorController.history,
);
visitorRouter.post("/", reception, validate(createVisitSchema), visitorController.create);
visitorRouter.patch("/:id", reception, validate(updateVisitSchema), visitorController.update);
visitorRouter.post(
    "/:id/check-in",
    reception,
    validate(checkInVisitSchema),
    visitorController.checkIn,
);
visitorRouter.post(
    "/:id/check-out",
    reception,
    validate(visitIdSchema),
    visitorController.checkOut,
);
visitorRouter.post(
    "/:id/cancel",
    reception,
    validate(visitIdSchema),
    visitorController.cancel,
);