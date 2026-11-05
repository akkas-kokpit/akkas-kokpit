import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
    DOCUMENT_MAX_SIZE,
    PERSONNEL_DOCUMENT_DIR,
    documentMimeFor,
    newDocumentStoredName,
} from "../utils/personnel-document-storage.js";

const upload = multer({
    storage: multer.diskStorage({
        destination: PERSONNEL_DOCUMENT_DIR,
        filename: (_req, file, callback) => {
            callback(null, newDocumentStoredName(file.originalname));
        },
    }),
    limits: { fileSize: DOCUMENT_MAX_SIZE, files: 1, fields: 5 },
    fileFilter: (_req, file, callback) => {
        if (!documentMimeFor(file.originalname)) {
            callback(
                new AppError("Yalnızca PDF, Word ve görsel dosyaları yüklenebilir.", {
                    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
                    code: "INVALID_FILE_TYPE",
                }),
            );
            return;
        }

        callback(null, true);
    },
});

/** "file" alanındaki tek evrakı alır; yükleme hatalarını anlaşılır mesajlara çevirir. */
export const personnelDocumentUpload = (
    req: Request,
    res: Response,
    next: NextFunction,
): void => {
    upload.single("file")(req, res, (error: unknown) => {
        if (error instanceof multer.MulterError) {
            const tooLarge = error.code === "LIMIT_FILE_SIZE";
            next(
                new AppError(
                    tooLarge ? "Dosya 10 MB'tan büyük olamaz." : "Dosya yüklenemedi.",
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