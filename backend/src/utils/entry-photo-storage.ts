import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import jwt from "jsonwebtoken";

import { env } from "../config/env.js";

/**
 * Panel'deki araç kayıtlarına eklenen fotoğraflar. Sunucuda /app/uploads
 * kalıcı klasörünün altına düşer (KİS ve duyuru dosyalarıyla aynı yer).
 */
export const ENTRY_PHOTO_DIR = path.resolve(
    process.env.ENTRY_PHOTO_DIR ?? "uploads/entry-photos",
);

mkdirSync(ENTRY_PHOTO_DIR, { recursive: true });

/** Ekran fotoğrafı küçültüp gönderir; bu sınır yalnız güvenlik içindir */
export const ENTRY_PHOTO_MAX_SIZE = 10 * 1024 * 1024;
export const ENTRY_PHOTO_MAX_COUNT = 5;

const EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
} as const;

export type EntryPhotoMime = keyof typeof EXTENSIONS;

/** Türü dosyanın adından değil içeriğinden anlar; fotoğraf değilse null */
export function detectPhotoMime(data: Buffer): EntryPhotoMime | null {
    if (data.length < 12) return null;
    if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
        return "image/jpeg";
    }
    if (data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") {
        return "image/png";
    }
    if (
        data.toString("latin1", 0, 4) === "RIFF" &&
        data.toString("latin1", 8, 12) === "WEBP"
    ) {
        return "image/webp";
    }
    return null;
}

export function entryPhotoPath(storedName: string): string {
    // basename: adın içinde "../" olsa bile klasör dışına çıkılmaz
    return path.join(ENTRY_PHOTO_DIR, path.basename(storedName));
}

export async function saveEntryPhoto(
    data: Buffer,
    mimeType: EntryPhotoMime,
): Promise<string> {
    const storedName = `${randomUUID()}.${EXTENSIONS[mimeType]}`;
    await writeFile(entryPhotoPath(storedName), data);
    return storedName;
}

export async function removeEntryPhoto(storedName: string): Promise<void> {
    try {
        await unlink(entryPhotoPath(storedName));
    } catch {
        // Dosya zaten yoksa sorun değil.
    }
}

/* ---------- Fotoğraf bağlantısı ---------- */

const LINK_AUDIENCE = "entry-photo";
const LINK_STEP_SECONDS = 60 * 60;
const LINK_TTL_SECONDS = 6 * 60 * 60;

/**
 * <img> oturum başlığı gönderemez: kaydı görebilen kişiye yalnız o fotoğrafı
 * açan süreli bir adres verilir. Başlangıç saat başına yuvarlanır; adres bir
 * saat aynı kaldığı için liste yenilenince fotoğraf yeniden inmez.
 */
export function entryPhotoLink(photo: { id: number }): {
    id: number;
    path: string;
} {
    const iat =
        Math.floor(Date.now() / 1000 / LINK_STEP_SECONDS) * LINK_STEP_SECONDS;
    const token = jwt.sign({ photoId: photo.id, iat }, env.jwtSecret, {
        audience: LINK_AUDIENCE,
        expiresIn: LINK_TTL_SECONDS,
    });

    return { id: photo.id, path: `/daily-entries/photos/${token}` };
}

/** Bağlantı geçerliyse fotoğrafın id'sini döner */
export function verifyEntryPhotoToken(token: string): number | null {
    try {
        const payload = jwt.verify(token, env.jwtSecret, {
            audience: LINK_AUDIENCE,
        });
        return typeof payload === "object" && typeof payload.photoId === "number"
            ? payload.photoId
            : null;
    } catch {
        return null;
    }
}