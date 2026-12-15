import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import {
  ANNOUNCEMENT_MAX_SIZE,
  ANNOUNCEMENT_UPLOAD_DIR,
  announcementMime,
  newAnnouncementStoredName,
  type AnnouncementFileKind,
} from "../utils/announcement-storage.js";
import { HTTP_STATUS } from "../utils/http-status.js";

const TYPE_MESSAGE: Record<AnnouncementFileKind, string> = {
  image: "Görsel PNG, JPG ya da WebP olmalı.",
  attachment: "Ek PDF, Word, Excel, PowerPoint ya da görsel (PNG, JPG, WebP) olmalı.",
};

const SIZE_MESSAGE: Record<AnnouncementFileKind, string> = {
  image: "Görsel 5 MB'tan büyük olamaz.",
  attachment: "Ek 20 MB'tan büyük olamaz.",
};

function uploaderFor(kind: AnnouncementFileKind) {
  return multer({
    storage: multer.diskStorage({
      destination: ANNOUNCEMENT_UPLOAD_DIR,
      filename: (_req, file, callback) => {
        callback(null, newAnnouncementStoredName(file.originalname));
      },
    }),
    limits: { fileSize: ANNOUNCEMENT_MAX_SIZE[kind], files: 1, fields: 5 },
    fileFilter: (_req, file, callback) => {
      if (!announcementMime(kind, file.originalname)) {
        callback(
          new AppError(TYPE_MESSAGE[kind], {
            statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
            code: "INVALID_FILE_TYPE",
          }),
        );
        return;
      }
      callback(null, true);
    },
  });
}

/** "file" alanındaki tek dosyayı (görsel ya da ek) alır */
export function announcementFileUpload(kind: AnnouncementFileKind) {
  const upload = uploaderFor(kind);

  return (req: Request, res: Response, next: NextFunction): void => {
    upload.single("file")(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        const tooBig = error.code === "LIMIT_FILE_SIZE";
        next(
          new AppError(tooBig ? SIZE_MESSAGE[kind] : "Dosya yüklenemedi.", {
            statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
            code: tooBig ? "FILE_TOO_LARGE" : "UPLOAD_FAILED",
          }),
        );
        return;
      }

      if (error) {
        next(error);
        return;
      }

      if (!req.file) {
        next(
          new AppError("Yüklenecek dosya seçilmedi.", {
            statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
            code: "FILE_REQUIRED",
          }),
        );
        return;
      }

      next();
    });
  };
}
