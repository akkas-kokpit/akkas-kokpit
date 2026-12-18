import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  newReceivableMediaName,
  RECEIVABLE_MEDIA_DIR,
  RECEIVABLE_MEDIA_MAX,
  receivableMediaKind,
} from "../utils/receivable-media-storage.js";

const upload = multer({
  storage: multer.diskStorage({
    destination: RECEIVABLE_MEDIA_DIR,
    filename: (_req, file, callback) => callback(null, newReceivableMediaName(file.originalname)),
  }),
  limits: { fileSize: RECEIVABLE_MEDIA_MAX, files: 1, fields: 5 },
  fileFilter: (_req, file, callback) => {
    if (!receivableMediaKind(file.originalname)) {
      callback(
        new AppError("Dosya PDF, Word, Excel, PowerPoint, metin ya da görsel (JPG, PNG) olmalı.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "INVALID_FILE_TYPE",
        }),
      );
      return;
    }
    callback(null, true);
  },
});

/** WhatsApp ile gönderilecek tek dosya ("file" alanı) */
export function receivableMediaUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const tooBig = error.code === "LIMIT_FILE_SIZE";
      next(
        new AppError(tooBig ? "Dosya 16 MB'tan büyük olamaz." : "Dosya yüklenemedi.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: tooBig ? "FILE_TOO_LARGE" : "UPLOAD_FAILED",
        }),
      );
      return;
    }
    next(error as Error | undefined);
  });
}
