import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { checkupReportUpload } from "../middlewares/checkup-report-upload.js";
import { validate } from "../middlewares/validate.js";
import { offerController } from "../modules/offer/offer.module.js";
import {
  contractSchema,
  createAreaSchema,
  createOfferSchema,
  createTypeSchema,
  emailOfferSchema,
  nextNumberSchema,
  offerExtraSchema,
  offerFileSchema,
  offerIdSchema,
  templateIdSchema,
  updateAreaSchema,
  updateOfferSchema,
  updateTypeSchema,
  uploadTemplateSchema,
  whatsappOfferSchema,
} from "../schemas/offer.schema.js";

/**
 * Teklifler. "Teklif hazırla" (offers:create) izni olanlar teklif hazırlar,
 * indirir, gönderir ve sözleşme oluşturur; kendi tekliflerini görür.
 * "Tüm teklifleri görüntüle" (offers:view-all) herkesinkini görür.
 * "Teklif alanlarını yönet" (offers:manage-areas) alan, tür ve şablonları yönetir.
 */
export const offerRouter = Router();

offerRouter.use(authenticate, requirePasswordChanged);

const sales = requirePermission("offers:create");
const admins = requirePermission("offers:manage-areas");

/* ---------- Teklif alanları (yönetim) — "/:id"den önce ---------- */
offerRouter.get("/areas", admins, offerController.listAreas);
offerRouter.post("/areas", admins, validate(createAreaSchema), offerController.createArea);
offerRouter.patch("/areas/:areaId", admins, validate(updateAreaSchema), offerController.updateArea);
offerRouter.post(
  "/areas/:areaId/types",
  admins,
  validate(createTypeSchema),
  offerController.createType,
);
offerRouter.patch("/types/:typeId", admins, validate(updateTypeSchema), offerController.updateType);
offerRouter.post(
  "/types/:typeId/templates/:kind",
  admins,
  validate(uploadTemplateSchema),
  checkupReportUpload,
  offerController.uploadTemplate,
);
offerRouter.get(
  "/templates/:templateId/file",
  admins,
  validate(templateIdSchema),
  offerController.downloadTemplate,
);

/* ---------- Teklifler ---------- */
offerRouter.get("/", sales, offerController.list);
offerRouter.get("/options", sales, offerController.options);
offerRouter.get("/visits", sales, offerController.visits);
offerRouter.get("/next-number", sales, validate(nextNumberSchema), offerController.nextNumber);
offerRouter.post("/", sales, validate(createOfferSchema), offerController.create);

offerRouter.get("/:id", sales, validate(offerIdSchema), offerController.get);
offerRouter.put("/:id", sales, validate(updateOfferSchema), offerController.update);
offerRouter.get(
  "/:id/files/:document/:format",
  sales,
  validate(offerFileSchema),
  offerController.download,
);
offerRouter.get(
  "/:id/extras/:templateId/:format",
  sales,
  validate(offerExtraSchema),
  offerController.downloadExtra,
);
offerRouter.post("/:id/email", sales, validate(emailOfferSchema), offerController.email);
offerRouter.post("/:id/whatsapp", sales, validate(whatsappOfferSchema), offerController.whatsapp);
offerRouter.post("/:id/contract", sales, validate(contractSchema), offerController.saveContract);
