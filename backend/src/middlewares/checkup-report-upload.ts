import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { REPORT_MAX_SIZE } from "../utils/checkup-report/storage.js";
import { HTTP_STATUS } from "../utils/http-status.js";

// Dosya önce bellekte tutulur: içeriği kontrol edildikten sonra diske yazılır.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: REPORT_MAX_SIZE, files: 1, fields: 5 },
  fileFilter: (_req, file, callback) => {
    if (!/\.docx$/i.test(file.originalname)) {
      callback(
        new AppError(
          "Yalnızca Word (.docx) dosyası yüklenebilir. Eski .doc dosyasını Word'de açıp \"Farklı Kaydet → Word Belgesi (.docx)\" ile kaydedin.",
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

/** "file" alanındaki tek Word dosyasını alır. */
export const checkupReportUpload = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      next(
        new AppError(
          tooLarge ? "Dosya 30 MB'tan büyük olamaz." : "Dosya yüklenemedi.",
          {
            statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
            code: tooLarge ? "FILE_TOO_LARGE" : "UPLOAD_FAILED",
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
