
import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  ATTACHMENT_MAX_SIZE,
  REPORT_UPLOAD_DIR,
  mimeForFile,
  newStoredName,
} from "../utils/report-storage.js";

const upload = multer({
  storage: multer.diskStorage({
    destination: REPORT_UPLOAD_DIR,
    filename: (_req, file, callback) => {
      callback(null, newStoredName(file.originalname));
    },
  }),
  limits: { fileSize: ATTACHMENT_MAX_SIZE, files: 1, fields: 5 },
  fileFilter: (_req, file, callback) => {
    if (!mimeForFile(file.originalname)) {
      callback(
        new AppError(
          "Yalnızca PDF, Word, Excel ve görsel dosyaları eklenebilir.",
          {
            statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
            code: "INVALID_FILE_TYPE",
          },
        ),
      );
      return;
    }

    callback(null, true);
  },
});

/** "file" alanındaki tek dosyayı alır; yükleme hatalarını anlaşılır mesajlara çevirir. */
export const reportFileUpload = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      next(
        new AppError(
          error.code === "LIMIT_FILE_SIZE"
            ? "Dosya 10 MB'tan büyük olamaz."
            : "Dosya yüklenemedi.",
          {
            statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
            code:
              error.code === "LIMIT_FILE_SIZE"
                ? "FILE_TOO_LARGE"
                : "UPLOAD_FAILED",
          },
        ),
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