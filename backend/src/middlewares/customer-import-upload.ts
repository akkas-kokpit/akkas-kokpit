import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/** Cari listesi Excel'i en fazla 20 MB (21 bin satırlık tam liste ~3 MB) */
const MAX_SIZE = 20 * 1024 * 1024;

// Dosya diske yazılmaz: bellekte okunur, işlem bitince bırakılır.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SIZE, files: 1, fields: 5 },
  fileFilter: (_req, file, callback) => {
    if (!/\.xlsx$/i.test(file.originalname)) {
      callback(
        new AppError(
          "Yalnızca Excel (.xlsx) dosyası yüklenebilir. Eski .xls dosyasını Excel'de açıp \"Farklı Kaydet → Excel Çalışma Kitabı (.xlsx)\" ile kaydedin.",
          { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code: "INVALID_FILE_TYPE" },
        ),
      );
      return;
    }
    callback(null, true);
  },
});

/** "file" alanındaki tek Excel dosyasını alır. */
export const customerImportUpload = (req: Request, res: Response, next: NextFunction): void => {
  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      next(
        new AppError(tooLarge ? "Dosya 20 MB'tan büyük olamaz." : "Dosya yüklenemedi.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: tooLarge ? "FILE_TOO_LARGE" : "UPLOAD_FAILED",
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
