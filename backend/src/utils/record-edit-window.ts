import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "./http-status.js";

/**
 * Aile ve acil durum kayıtlarının düzenleme süresi.
 *
 * Kayıt eklendikten sonra 7 gün boyunca düzenlenip silinebilir, sonra
 * kilitlenir. Süre kaydın ilk eklendiği andan sayılır; düzenlemek süreyi
 * uzatmaz. Admin için süre sınırı yoktur.
 */
export const RECORD_EDIT_WINDOW_DAYS = 7;

const WINDOW_MS = RECORD_EDIT_WINDOW_DAYS * 24 * 60 * 60 * 1000;

/** Kaydın düzenlenebileceği son an */
export function editableUntil(createdAt: Date): Date {
    return new Date(createdAt.getTime() + WINDOW_MS);
}

/** Süresi dolmuş (kilitli) mi */
export function isRecordLocked(createdAt: Date, now: Date = new Date()): boolean {
    return now.getTime() >= editableUntil(createdAt).getTime();
}

/** Süre dolduysa ve kişi Admin değilse 403 */
export function assertRecordEditable(createdAt: Date, isAdmin: boolean): void {
    if (isAdmin || !isRecordLocked(createdAt)) return;
    throw new AppError(
        `Bu kayıt eklendikten ${RECORD_EDIT_WINDOW_DAYS} gün sonra kilitlendi; artık düzenlenemez ve silinemez.`,
        { statusCode: HTTP_STATUS.FORBIDDEN, code: "RECORD_LOCKED" },
    );
}

/** Kaydı başka bir yerden eklendiği için değiştiremeyen kişiye 403 */
export function recordSourceForbidden(message: string): AppError {
    return new AppError(message, {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "RECORD_SOURCE_FORBIDDEN",
    });
}