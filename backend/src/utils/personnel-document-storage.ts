import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink } from "node:fs/promises";
import path from "node:path";

/**
 * Özlük evraklarının saklandığı klasör. Rapor eklerinden ayrı tutulur.
 * Hassas belgeler olduğu için bu klasör statik olarak dışarı açılmamalı;
 * dosyalar yalnızca yetki kontrolünden geçen uç noktadan verilir.
 */
export const PERSONNEL_DOCUMENT_DIR = path.resolve(
    process.env.PERSONNEL_DOCUMENT_DIR ?? "uploads/personnel-documents",
);

mkdirSync(PERSONNEL_DOCUMENT_DIR, { recursive: true });

export const DOCUMENT_MAX_SIZE = 10 * 1024 * 1024;

/** Evrak olarak kabul edilen türler: taranmış belge, fotoğraf, Word. */
const MIME_BY_EXTENSION: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    heic: "image/heic",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function extensionOf(fileName: string): string {
    const ext = path.extname(fileName).slice(1).toLowerCase();
    return /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
}

/** İzin verilen bir türse MIME türünü, değilse null döner. */
export function documentMimeFor(fileName: string): string | null {
    return MIME_BY_EXTENSION[extensionOf(fileName)] ?? null;
}

/** Sunucuda saklanacak tahmin edilemez dosya adı */
export function newDocumentStoredName(originalName: string): string {
    const ext = extensionOf(originalName);
    return ext ? `${randomUUID()}.${ext}` : randomUUID();
}

export function documentFilePath(storedName: string): string {
    // basename: adın içinde klasör geçişi ("../") olsa bile klasör dışına çıkılmaz.
    return path.join(PERSONNEL_DOCUMENT_DIR, path.basename(storedName));
}

export async function removeDocumentFile(storedName: string): Promise<void> {
    try {
        await unlink(documentFilePath(storedName));
    } catch {
        // Dosya zaten yoksa sorun değil.
    }
}