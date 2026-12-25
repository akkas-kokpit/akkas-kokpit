import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";

// Dosya diske yazılmaz: içinde kişisel veri var, okunup bellekten atılır
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 2 } });

const reject = (message: string, code: string) =>
  new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });

/** "file" alanındaki tek Excel dosyasını alır */
export const kvkUpload = (req: Request, res: Response, next: NextFunction): void => {
  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      next(reject(tooLarge ? "Dosya 15 MB'tan büyük olamaz." : "Dosya yüklenemedi.", tooLarge ? "FILE_TOO_LARGE" : "UPLOAD_FAILED"));
    } else if (error) next(error);
    else if (!req.file) next(reject("Excel dosyası seçin.", "FILE_REQUIRED"));
    else if (!/\.xlsx$/i.test(req.file.originalname)) next(reject("Yalnız .xlsx dosyası yüklenebilir.", "INVALID_FILE_TYPE"));
    else next();
  });
};
