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
  bulkDeactivateOffersSchema,
  bulkReactivateOffersSchema,
  contractSchema,
  createAreaSchema,
  createOfferSchema,
  createTypeSchema,
  deactivateOfferSchema,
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
 * Teklifler silinmez, pasife alınır. Kendi gönderilmemiş teklifini hazırlayan;
 * diğerlerini "Teklifleri pasife al" (offers:deactivate) izni olan pasife alır
 * (kurallar serviste).
 */
export const offerRouter = Router();

offerRouter.use(authenticate, requirePasswordChanged);

const sales = requirePermission("offers:create");
const admins = requirePermission("offers:manage-areas");
/** Çoklu pasife alma / aktif yapma sadece "Teklifleri pasife al" izniyle */
const deactivators = requirePermission("offers:deactivate");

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
offerRouter.post(
  "/bulk-deactivate",
  sales,
  deactivators,
  validate(bulkDeactivateOffersSchema),
  offerController.deactivateMany,
);
offerRouter.post(
  "/bulk-reactivate",
  sales,
  deactivators,
  validate(bulkReactivateOffersSchema),
  offerController.reactivateMany,
);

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
offerRouter.post(
  "/:id/deactivate",
  sales,
  validate(deactivateOfferSchema),
  offerController.deactivate,
);
offerRouter.post("/:id/reactivate", sales, validate(offerIdSchema), offerController.reactivate);
