import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink } from "node:fs/promises";
import path from "node:path";

/** Rapor eklerinin saklandığı klasör */
export const REPORT_UPLOAD_DIR = path.resolve(
  process.env.REPORT_UPLOAD_DIR ?? "uploads/reports",
);

mkdirSync(REPORT_UPLOAD_DIR, { recursive: true });

export const ATTACHMENT_MAX_SIZE = 10 * 1024 * 1024;
export const ATTACHMENT_MAX_COUNT = 10;

/**
 * Bilgisayarda program gibi çalışabilen dosyalar. Mail servislerinin de
 * engellediği türler; bunların dışındaki her dosya eklenebilir.
 */
const BLOCKED_EXTENSIONS = new Set([
  "exe", "msi", "msp", "bat", "cmd", "com", "scr", "pif", "cpl",
  "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta",
  "jar", "lnk", "reg", "dll", "sys", "inf", "gadget", "application",
  "sh", "app", "apk",
]);

/** Bilinen türler; listede olmayanlar "indirilecek dosya" olarak gönderilir. */
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  txt: "text/plain",
  zip: "application/zip",
  rar: "application/vnd.rar",
  "7z": "application/x-7z-compressed",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  mp4: "video/mp4",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
};

/** Tarayıcıda güvenle gösterilebilen türler; diğer her şey indirilir. */
const INLINE_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function extensionOf(fileName: string): string {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
}

/** Engelli bir türse null, değilse sunucunun göndereceği dosya türünü döner. */
export function mimeForFile(fileName: string): string | null {
  const ext = extensionOf(fileName);

  if (BLOCKED_EXTENSIONS.has(ext)) {
    return null;
  }

  return MIME_BY_EXTENSION[ext] ?? "application/octet-stream";
}

/** PDF ve fotoğraflar tarayıcıda açılır, diğerleri indirilir. */
export function isInlineViewable(mimeType: string): boolean {
  return INLINE_TYPES.has(mimeType);
}

/** Sunucuda saklanacak tahmin edilemez dosya adı */
export function newStoredName(originalName: string): string {
  const ext = extensionOf(originalName);
  return ext ? `${randomUUID()}.${ext}` : randomUUID();
}

export function storedFilePath(storedName: string): string {
  // basename: adın içinde klasör geçişi ("../") olsa bile klasör dışına çıkılmaz.
  return path.join(REPORT_UPLOAD_DIR, path.basename(storedName));
}

export async function removeStoredFile(storedName: string): Promise<void> {
  try {
    await unlink(storedFilePath(storedName));
  } catch {
    // Dosya zaten yoksa sorun değil.
  }
}

/**
 * Yükleme kütüphanesi dosya adını latin1 olarak okuyor; Türkçe karakterler
 * bozulmasın diye UTF-8'e çevrilir. Ad ayrıca klasör işaretlerinden temizlenir.
 */
export function cleanFileName(rawName: string): string {
  const hasWideChars = [...rawName].some((char) => char.charCodeAt(0) > 0xff);
  let name = rawName;

  if (!hasWideChars) {
    const decoded = Buffer.from(rawName, "latin1").toString("utf8");
    if (!decoded.includes("\uFFFD")) name = decoded;
  }

  return path.basename(name.replace(/\\/g, "/")).slice(0, 200) || "dosya";
}