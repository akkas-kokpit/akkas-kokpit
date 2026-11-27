import type { NextFunction, Request, Response } from "express";
import multer from "multer";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
    isAllowedPhotoMime,
    newPhotoStoredName,
    PHOTO_MAX_SIZE,
    PROFILE_PHOTO_DIR,
} from "../utils/profile-photo-storage.js";

const upload = multer({
    storage: multer.diskStorage({
        destination: PROFILE_PHOTO_DIR,
        filename: (_req, file, callback) => {
            callback(null, newPhotoStoredName(file.mimetype));
        },
    }),
    limits: { fileSize: PHOTO_MAX_SIZE, files: 1, fields: 2 },
    fileFilter: (_req, file, callback) => {
        if (!isAllowedPhotoMime(file.mimetype)) {
            callback(
                new AppError("Yalnızca JPG, PNG veya WebP fotoğraf yüklenebilir.", {
                    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
                    code: "INVALID_FILE_TYPE",
                }),
            );
            return;
        }

        callback(null, true);
    },
});

/** "file" alanındaki tek fotoğrafı alır; yükleme hatalarını anlaşılır mesajlara çevirir. */
export const profilePhotoUpload = (
    req: Request,
    res: Response,
    next: NextFunction,
): void => {
    upload.single("file")(req, res, (error: unknown) => {
        if (error instanceof multer.MulterError) {
            const tooLarge = error.code === "LIMIT_FILE_SIZE";
            next(
                new AppError(
                    tooLarge ? "Fotoğraf 2 MB'tan büyük olamaz." : "Fotoğraf yüklenemedi.",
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
                new AppError("Yüklenecek fotoğraf seçilmedi.", {
                    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
                    code: "FILE_REQUIRED",
                }),
            );
            return;
        }

        next();
    });
};