import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
    ISG_TRACKING_FILE_DIR,
    ISG_TRACKING_FILE_MAX_SIZE,
    isgTrackingMimeFor,
    newIsgTrackingStoredName,
} from "../utils/isg-tracking-storage.js";

const upload = multer({
    storage: multer.diskStorage({
        destination: ISG_TRACKING_FILE_DIR,
        filename: (_req, file, callback) => {
            callback(null, newIsgTrackingStoredName(file.originalname));
        },
    }),
    limits: { fileSize: ISG_TRACKING_FILE_MAX_SIZE, files: 1, fields: 5 },
    fileFilter: (_req, file, callback) => {
        if (!isgTrackingMimeFor(file.originalname)) {
            callback(
                new AppError("Yalnızca PDF, JPG ve PNG dosyaları yüklenebilir.", {
                    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
                    code: "INVALID_FILE_TYPE",
                }),
            );
            return;
        }

        callback(null, true);
    },
});

/** "file" alanındaki tek dosyayı alır; yükleme hatalarını anlaşılır mesajlara çevirir. */
export const isgTrackingUpload = (req: Request, res: Response, next: NextFunction): void => {
    upload.single("file")(req, res, (error: unknown) => {
        if (error instanceof multer.MulterError) {
            const tooLarge = error.code === "LIMIT_FILE_SIZE";
            next(
                new AppError(tooLarge ? "Dosya 10 MB'tan büyük olamaz." : "Dosya yüklenemedi.", {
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
