import { Router } from "express";

import { requirePermission } from "../middlewares/auth.js";
import { personnelDocumentUpload } from "../middlewares/personnel-document-upload.js";
import { validate } from "../middlewares/validate.js";
import { assetController as c } from "../modules/asset/asset.module.js";
import {
    assetEventReportSchema,
    assetIdSchema,
    assignAssetSchema,
    createAssetCategorySchema,
    createAssetSchema,
    disposeAssetSchema,
    personAssetsSchema,
    returnAssetSchema,
    returnFromServiceSchema,
    sendToServiceSchema,
    updateAssetSchema,
} from "../schemas/asset.schema.js";

/**
 * Demirbaş (zimmet) uçları. personnel.routes.ts içinde "/assets" altına
 * bağlanır: /api/personnel/assets/...
 * Giriş ve şifre kontrolü personnelRouter'da yapılıyor.
 */
export const assetRouter = Router();

const view = requirePermission("assets:view");
const edit = requirePermission("assets:edit");
const mine = requirePermission("my-assets:view");

/* ------------------------------ Kategoriler ------------------------------ */

assetRouter.get("/categories", view, c.listCategories);
assetRouter.post(
    "/categories",
    view,
    edit,
    validate(createAssetCategorySchema),
    c.createCategory,
);


/* ------------------------------ Operatörler ------------------------------ */

assetRouter.get("/phone-operators", view, c.listPhoneOperators);

/* -------------------------------- Cihazlar ------------------------------- */

assetRouter.get("/me", mine, c.listMine);
assetRouter.get(
    "/me/:assetId/events/:eventId/report",
    mine,
    validate(assetEventReportSchema),
    c.downloadMyReport,
);

assetRouter.get("/", view, c.list);
// Kişi kartı: personelin zimmet dönemleri ("/:assetId"den önce olmalı)
assetRouter.get("/people/:userId", view, validate(personAssetsSchema), c.listForPerson);
assetRouter.post("/", view, edit, validate(createAssetSchema), c.create);
assetRouter.get("/:assetId", view, validate(assetIdSchema), c.get);
assetRouter.patch("/:assetId", view, edit, validate(updateAssetSchema), c.update);

/* ------------------------------- Hareketler ------------------------------ */

assetRouter.post("/:assetId/assign", view, edit, validate(assignAssetSchema), c.assign);
assetRouter.post("/:assetId/return", view, edit, validate(returnAssetSchema), c.returnAsset);
assetRouter.post("/:assetId/service", view, edit, validate(sendToServiceSchema), c.sendToService);
assetRouter.post(
    "/:assetId/service-return",
    view,
    edit,
    validate(returnFromServiceSchema),
    c.returnFromService,
);
assetRouter.post("/:assetId/dispose", view, edit, validate(disposeAssetSchema), c.dispose);

/* ------------------------------- Tutanaklar ------------------------------ */
/* Yetki ve parametre kontrolü dosya yüklemeden önce yapılır. */

assetRouter.post(
    "/:assetId/events/:eventId/report",
    view,
    edit,
    validate(assetEventReportSchema),
    personnelDocumentUpload,
    c.uploadReport,
);
assetRouter.get(
    "/:assetId/events/:eventId/report",
    view,
    validate(assetEventReportSchema),
    c.downloadReport,
);