import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { COVER_LOGO_MAX_SIZE } from "../utils/checkup-report/cover-logo.js";
import { HTTP_STATUS } from "../utils/http-status.js";

// Dosya önce bellekte tutulur: içeriği kontrol edildikten sonra diske yazılır.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: COVER_LOGO_MAX_SIZE, files: 1, fields: 2 },
  fileFilter: (_req, file, callback) => {
    if (!/\.(png|jpe?g)$/i.test(file.originalname)) {
      callback(
        new AppError("Logo PNG ya da JPG dosyası olmalı.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "INVALID_FILE_TYPE",
        }),
      );
      return;
    }
    callback(null, true);
  },
});

/** "file" alanındaki tek logo dosyasını alır. */
export const checkupLogoUpload = (req: Request, res: Response, next: NextFunction): void => {
  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      next(
        new AppError(tooLarge ? "Logo 2 MB'tan büyük olamaz." : "Logo yüklenemedi.", {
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
        new AppError("Yüklenecek logo seçilmedi.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "FILE_REQUIRED",
        }),
      );
      return;
    }
    next();
  });
};
