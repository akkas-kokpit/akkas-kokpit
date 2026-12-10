import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import {
  CHAT_MAX_FILES,
  CHAT_MAX_VIDEO_SIZE,
  CHAT_PHOTO_MAX_SIZE,
  isChatPhotoName,
  CHAT_UPLOAD_DIR,
  chatMime,
  newChatStoredName,
} from "../utils/chat-storage.js";
import { HTTP_STATUS } from "../utils/http-status.js";

const upload = multer({
  storage: multer.diskStorage({
    destination: CHAT_UPLOAD_DIR,
    filename: (_req, file, callback) => {
      callback(null, newChatStoredName(file.originalname));
    },
  }),
  // Video 50 MB'a kadar; diğer dosyaların 20 MB sınırı serviste kontrol edilir
  limits: { fileSize: CHAT_MAX_VIDEO_SIZE, files: CHAT_MAX_FILES, fields: 8 },
  fileFilter: (_req, file, callback) => {
    if (!chatMime(file.originalname, file.mimetype)) {
      callback(
        new AppError(
          "Dosya PDF, Word, Excel, PowerPoint, görsel, video, ses, metin ya da ZIP olmalı.",
          { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code: "INVALID_FILE_TYPE" },
        ),
      );
      return;
    }
    callback(null, true);
  },
});

/**
 * Mesaj gönderme: "body" metni ve "files" alanındaki en fazla 5 dosya
 * (multipart). Dosya yoksa da çalışır; metin ve dosyanın ikisi birden boşsa
 * servis reddeder.
 */
export function chatMessageUpload(req: Request, res: Response, next: NextFunction): void {
  upload.array("files", CHAT_MAX_FILES)(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const message =
        error.code === "LIMIT_FILE_SIZE"
          ? "Video 50 MB'tan, diğer dosyalar 20 MB'tan büyük olamaz."
          : error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE"
            ? `Bir mesajda en fazla ${CHAT_MAX_FILES} dosya gönderilebilir.`
            : "Dosya yüklenemedi.";
      next(
        new AppError(message, {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "UPLOAD_FAILED",
        }),
      );
      return;
    }
    next(error ?? undefined);
  });
}

const photoUpload = multer({
  storage: multer.diskStorage({
    destination: CHAT_UPLOAD_DIR,
    filename: (_req, file, callback) => {
      callback(null, newChatStoredName(file.originalname));
    },
  }),
  limits: { fileSize: CHAT_PHOTO_MAX_SIZE, files: 1, fields: 2 },
  fileFilter: (_req, file, callback) => {
    if (!isChatPhotoName(file.originalname)) {
      callback(
        new AppError("Grup fotoğrafı PNG, JPG ya da WebP olmalı.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "INVALID_FILE_TYPE",
        }),
      );
      return;
    }
    callback(null, true);
  },
});

/** Grup fotoğrafı: "photo" alanında tek görsel, en fazla 5 MB */
export function chatPhotoUpload(req: Request, res: Response, next: NextFunction): void {
  photoUpload.single("photo")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      next(
        new AppError(error.code === "LIMIT_FILE_SIZE" ? "Fotoğraf 5 MB'tan büyük olamaz." : "Fotoğraf yüklenemedi.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "UPLOAD_FAILED",
        }),
      );
      return;
    }
    next(error ?? undefined);
  });
}
