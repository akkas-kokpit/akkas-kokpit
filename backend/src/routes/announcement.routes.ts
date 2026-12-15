import { Router } from "express";

import { announcementFileUpload } from "../middlewares/announcement-upload.js";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { announcementController } from "../modules/announcement/announcement.module.js";
import {
  announcementAttachmentSchema,
  announcementIdSchema,
  createAnnouncementSchema,
  updateAnnouncementSchema,
} from "../schemas/announcement.schema.js";

/**
 * Duyurular. Okumak için ayrı izin gerekmez: Kokpit'e giren herkes yayındaki
 * duyuruları görür ve "Okudum" der. Eklemek, düzenlemek ve kimin okuduğunu
 * görmek eskiden "announcements:manage" (Duyuru Yönetimi sayfası) isterdi.
 * Duyurular KİS'e taşındı; ekranlar kaldırıldı, eski kayıtlar silinene kadar
 * yönetim uçları yalnız yetki yöneticisine (Admin) açık kalır.
 */
export const announcementRouter = Router();

const manage = requirePermission("permissions:manage");

/* ---------- Oturumsuz: süreli bağlantıyla dosya ---------- */

// <img> ve yeni sekmedeki PDF "Authorization" başlığı gönderemez; bağlantıdaki
// anahtar, duyuruyu görebilen kişiye listede verilir.
announcementRouter.get("/files/:token", announcementController.serveFile);

/* ---------- Oturum gerekli ---------- */

announcementRouter.use(authenticate, requirePasswordChanged);

// Herkes
announcementRouter.get("/unread", announcementController.unread);
announcementRouter.get("/", announcementController.list);
announcementRouter.post("/:id/read", validate(announcementIdSchema), announcementController.markRead);

// Duyuru Yönetimi
announcementRouter.get("/manage", manage, announcementController.listAll);
announcementRouter.post("/", manage, validate(createAnnouncementSchema), announcementController.create);
announcementRouter.patch("/:id", manage, validate(updateAnnouncementSchema), announcementController.update);
announcementRouter.delete("/:id", manage, validate(announcementIdSchema), announcementController.remove);
announcementRouter.get("/:id/readers", manage, validate(announcementIdSchema), announcementController.readers);

// Görsel ve ekler
announcementRouter.post(
  "/:id/image",
  manage,
  validate(announcementIdSchema),
  announcementFileUpload("image"),
  announcementController.uploadImage,
);
announcementRouter.delete("/:id/image", manage, validate(announcementIdSchema), announcementController.deleteImage);
announcementRouter.post(
  "/:id/attachments",
  manage,
  validate(announcementIdSchema),
  announcementFileUpload("attachment"),
  announcementController.uploadAttachment,
);
announcementRouter.delete(
  "/:id/attachments/:attachmentId",
  manage,
  validate(announcementAttachmentSchema),
  announcementController.deleteAttachment,
);
