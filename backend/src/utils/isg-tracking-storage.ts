import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink } from "node:fs/promises";
import path from "node:path";

/**
 * İSG Takip dosyaları: eğitim sertifikaları, makine satın alma sözleşmeleri,
 * bakım formları ve kalibrasyon sertifikaları. Klasör statik olarak dışarı
 * açılmaz; dosyalar yalnızca yetki kontrolünden geçen uç noktadan verilir.
 */
export const ISG_TRACKING_FILE_DIR = path.resolve(
    process.env.ISG_TRACKING_FILE_DIR ?? "uploads/isg-tracking",
);

mkdirSync(ISG_TRACKING_FILE_DIR, { recursive: true });

export const ISG_TRACKING_FILE_MAX_SIZE = 10 * 1024 * 1024;

/** Kabul edilen türler: PDF ve görsel (taranmış belge, fotoğraf) */
const MIME_BY_EXTENSION: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
};

function extensionOf(fileName: string): string {
    const ext = path.extname(fileName).slice(1).toLowerCase();
    return /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
}

/** İzin verilen bir türse MIME türünü, değilse null döner. */
export function isgTrackingMimeFor(fileName: string): string | null {
    return MIME_BY_EXTENSION[extensionOf(fileName)] ?? null;
}

/** Sunucuda saklanacak tahmin edilemez dosya adı */
export function newIsgTrackingStoredName(originalName: string): string {
    const ext = extensionOf(originalName);
    return ext ? `${randomUUID()}.${ext}` : randomUUID();
}

export function isgTrackingFilePath(storedName: string): string {
    // basename: adın içinde klasör geçişi ("../") olsa bile klasör dışına çıkılmaz.
    return path.join(ISG_TRACKING_FILE_DIR, path.basename(storedName));
}

export async function removeIsgTrackingFile(storedName: string | null | undefined): Promise<void> {
    if (!storedName) return;
    try {
        await unlink(isgTrackingFilePath(storedName));
    } catch {
        // Dosya zaten yoksa sorun değil.
    }
}
