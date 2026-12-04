import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  TRAINING_MAX_SIZE,
  TRAINING_UPLOAD_DIR,
  newTrainingStoredName,
  trainingMime,
  type TrainingFileKind,
} from "../utils/training-storage.js";

const TYPE_MESSAGE: Record<TrainingFileKind, string> = {
  video: "Video MP4 ya da WebM olmalı.",
  guide: "Kılavuz PDF olmalı.",
};

const SIZE_MESSAGE: Record<TrainingFileKind, string> = {
  video: "Video 300 MB'tan büyük olamaz.",
  guide: "Kılavuz 30 MB'tan büyük olamaz.",
};

function uploaderFor(kind: TrainingFileKind) {
  return multer({
    storage: multer.diskStorage({
      destination: TRAINING_UPLOAD_DIR,
      filename: (_req, file, callback) => {
        callback(null, newTrainingStoredName(file.originalname));
      },
    }),
    limits: { fileSize: TRAINING_MAX_SIZE[kind], files: 1, fields: 5 },
    fileFilter: (_req, file, callback) => {
      if (!trainingMime(kind, file.originalname)) {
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

/** "file" alanındaki tek dosyayı (video ya da kılavuz) alır */
export function trainingFileUpload(kind: TrainingFileKind) {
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
