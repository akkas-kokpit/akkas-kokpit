import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { open, unlink } from "node:fs/promises";
import path from "node:path";

/**
 * Profil fotoğraflarının saklandığı klasör. Özlük evraklarından ayrı tutulur.
 * Fotoğraflar <img> ile gösterildiği için (tarayıcı token gönderemez) giriş
 * kontrolü olmadan verilir; dosya adları tahmin edilemez UUID'lerdir.
 */
export const PROFILE_PHOTO_DIR = path.resolve(
    process.env.PROFILE_PHOTO_DIR ?? "uploads/profile-photos",
);

mkdirSync(PROFILE_PHOTO_DIR, { recursive: true });

/** Tarayıcı fotoğrafı 512×512 JPG'ye kırpıp gönderir (~100 KB); 2 MB fazlasıyla yeter */
export const PHOTO_MAX_SIZE = 2 * 1024 * 1024;

const EXTENSION_BY_MIME: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
};

/** Sunucuda saklanan fotoğraf adı biçimi: <uuid>.<uzantı> */
const STORED_NAME_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

export function isAllowedPhotoMime(mimeType: string): boolean {
    return mimeType in EXTENSION_BY_MIME;
}

export function newPhotoStoredName(mimeType: string): string {
    return `${randomUUID()}.${EXTENSION_BY_MIME[mimeType] ?? "jpg"}`;
}

export function isValidPhotoStoredName(storedName: string): boolean {
    return STORED_NAME_PATTERN.test(storedName);
}

export function photoFilePath(storedName: string): string {
    // basename: adın içinde klasör geçişi ("../") olsa bile klasör dışına çıkılmaz.
    return path.join(PROFILE_PHOTO_DIR, path.basename(storedName));
}

/** Frontend'in API adresinin arkasına eklediği yol (örn. /auth/photos/<ad>.jpg) */
export function photoUrlFor(storedName: string | null | undefined): string | null {
    return storedName ? `/auth/photos/${storedName}` : null;
}

export async function removePhotoFile(storedName: string | null | undefined): Promise<void> {
    if (!storedName) return;
    try {
        await unlink(photoFilePath(storedName));
    } catch {
        // Dosya zaten yoksa sorun değil.
    }
}

/**
 * Dosyanın gerçekten JPG / PNG / WebP olduğunu ilk baytlarından kontrol eder.
 * Uzantısı değiştirilmiş başka bir dosya fotoğraf diye kaydedilmesin.
 */
export async function isRealImageFile(filePath: string): Promise<boolean> {
    const file = await open(filePath, "r");
    try {
        const buffer = Buffer.alloc(12);
        await file.read(buffer, 0, 12, 0);
        const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
        const isPng = buffer.subarray(0, 8).equals(
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        );
        const isWebp =
            buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
            buffer.subarray(8, 12).toString("ascii") === "WEBP";
        return isJpeg || isPng || isWebp;
    } finally {
        await file.close();
    }
}