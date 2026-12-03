import { Router } from "express";
import type { NextFunction, Request, Response } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { trainingFileUpload } from "../middlewares/training-upload.js";
import { validate } from "../middlewares/validate.js";
import { trainingController } from "../modules/training/training.module.js";
import {
  createTrainingSchema,
  fileKindSchema,
  reorderTrainingSchema,
  trainingIdSchema,
  updateTrainingSchema,
  watchedSchema,
} from "../schemas/training.schema.js";

export const trainingRouter = Router();

/** Eğitim İçerikleri sayfasının izni */
const manage = requirePermission("trainings:manage");
/** Eğitimler: izlemek için "trainings:view" (yükleyen yönetici de izleyebilir) */
const view = requirePermission("trainings:view", "trainings:manage");

/* ---------- Oturumsuz: süreli bağlantıyla dosya ---------- */

// <video> ve yeni sekmedeki PDF "Authorization" başlığı gönderemez;
// bağlantıdaki anahtar yetki kontrolünden sonra üretilir.
trainingRouter.get("/files/:token", trainingController.serveFile);

/* ---------- Oturum gerekli ---------- */

trainingRouter.use(authenticate, requirePasswordChanged);

// Eğitimler yetkisi olan: kendi sayfalarının eğitimleri (Eğitimler ve "Nasıl kullanılır?")
trainingRouter.get("/", view, trainingController.list);
trainingRouter.post("/:id/watched", view, validate(watchedSchema), trainingController.setWatched);
trainingRouter.get("/:id/:kind/link", view, validate(fileKindSchema), trainingController.fileLink);

// Eğitim İçerikleri
trainingRouter.get("/manage", manage, trainingController.listAll);
trainingRouter.post("/", manage, validate(createTrainingSchema), trainingController.create);
trainingRouter.put("/order", manage, validate(reorderTrainingSchema), trainingController.reorder);
trainingRouter.patch("/:id", manage, validate(updateTrainingSchema), trainingController.update);
trainingRouter.delete("/:id", manage, validate(trainingIdSchema), trainingController.remove);

/** Yükleme türüne göre (video / kılavuz) doğru sınırlarla dosyayı alır */
const videoUpload = trainingFileUpload("video");
const guideUpload = trainingFileUpload("guide");
const uploadByKind = (req: Request, res: Response, next: NextFunction) =>
  req.params.kind === "video"
    ? videoUpload(req, res, next)
    : guideUpload(req, res, next);

trainingRouter.post(
  "/:id/:kind",
  manage,
  validate(fileKindSchema),
  uploadByKind,
  trainingController.uploadFile,
);
trainingRouter.delete(
  "/:id/:kind",
  manage,
  validate(fileKindSchema),
  trainingController.deleteFile,
);
