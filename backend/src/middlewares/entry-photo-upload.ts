import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { ENTRY_PHOTO_MAX_SIZE } from "../utils/entry-photo-storage.js";
import { HTTP_STATUS } from "../utils/http-status.js";

// Diske yazmadan önce içeriğine ve kaydın sahibine bakılır
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: ENTRY_PHOTO_MAX_SIZE, files: 1, fields: 2 },
});

const reject = (message: string, code: string) =>
    new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });

/** "file" alanındaki tek fotoğrafı alır */
export const entryPhotoUpload = (
    req: Request,
    res: Response,
    next: NextFunction,
): void => {
    upload.single("file")(req, res, (error: unknown) => {
        if (error instanceof multer.MulterError) {
            const tooLarge = error.code === "LIMIT_FILE_SIZE";
            next(
                reject(
                    tooLarge ? "Fotoğraf 10 MB'tan büyük olamaz." : "Fotoğraf yüklenemedi.",
                    tooLarge ? "FILE_TOO_LARGE" : "UPLOAD_FAILED",
                ),
            );
        } else if (error) next(error);
        else if (!req.file) next(reject("Fotoğraf seçilmedi.", "FILE_REQUIRED"));
        else next();
    });
};