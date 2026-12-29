import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { copyFile, unlink } from "node:fs/promises";
import path from "node:path";

/**
 * Hukuk Takip belgeleri (dilekçe, karar, tutanak, vekâletname...). Klasör statik
 * olarak dışarı açılmaz; dosyalar yalnızca yetki kontrolünden geçen uçtan verilir.
 */
export const LEGAL_FILE_DIR = path.resolve(process.env.LEGAL_FILE_DIR ?? "uploads/legal");

mkdirSync(LEGAL_FILE_DIR, { recursive: true });

export const LEGAL_FILE_MAX_SIZE = 10 * 1024 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function extensionOf(fileName: string): string {
    const ext = path.extname(fileName).slice(1).toLowerCase();
    return /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
}

/** İzin verilen bir türse MIME türünü, değilse null döner. */
export function legalMimeFor(fileName: string): string | null {
    return MIME_BY_EXTENSION[extensionOf(fileName)] ?? null;
}

/** Sunucuda saklanacak tahmin edilemez dosya adı */
export function newLegalStoredName(originalName: string): string {
    const ext = extensionOf(originalName);
    return ext ? `${randomUUID()}.${ext}` : randomUUID();
}

export function legalFilePath(storedName: string): string {
    // basename: adın içinde klasör geçişi ("../") olsa bile klasör dışına çıkılmaz.
    return path.join(LEGAL_FILE_DIR, path.basename(storedName));
}

/** Alacak dosyasındaki belge hukuki dosyaya kopyalanır: biri kaldırılınca öbürü etkilenmez */
export async function copyLegalFile(storedName: string): Promise<string> {
    const copy = newLegalStoredName(storedName);
    await copyFile(legalFilePath(storedName), legalFilePath(copy));
    return copy;
}

export async function removeLegalFile(storedName: string): Promise<void> {
    try {
        await unlink(legalFilePath(storedName));
    } catch {
        // Dosya zaten yoksa sorun değil.
    }
}
