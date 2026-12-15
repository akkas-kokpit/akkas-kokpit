import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink } from "node:fs/promises";
import path from "node:path";

import jwt from "jsonwebtoken";

import { env } from "../config/env.js";

/**
 * Duyuru görselleri ve ekleri. Sunucuda /app/uploads kalıcı klasörünün
 * altına düşer (eğitim dosyalarıyla aynı yer: Docker'da çalışma klasörü /app).
 */
export const ANNOUNCEMENT_UPLOAD_DIR = path.resolve(
  process.env.ANNOUNCEMENT_UPLOAD_DIR ?? "uploads/announcements",
);

mkdirSync(ANNOUNCEMENT_UPLOAD_DIR, { recursive: true });

/** image: metnin üstündeki görsel · attachment: dosya eki */
export type AnnouncementFileKind = "image" | "attachment";

/** Görsel en fazla 5 MB, ek en fazla 20 MB */
export const ANNOUNCEMENT_MAX_SIZE: Record<AnnouncementFileKind, number> = {
  image: 5 * 1024 * 1024,
  attachment: 20 * 1024 * 1024,
};

/** Duyuru başına en fazla ek sayısı */
export const ANNOUNCEMENT_MAX_ATTACHMENTS = 5;

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const ATTACHMENT_TYPES: Record<string, string> = {
  ...IMAGE_TYPES,
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const TYPES: Record<AnnouncementFileKind, Record<string, string>> = {
  image: IMAGE_TYPES,
  attachment: ATTACHMENT_TYPES,
};

/** Tarayıcıda açılabilen türler; diğerleri (Word, Excel…) her zaman indirilir */
const INLINE_TYPES = new Set(["application/pdf", ...Object.values(IMAGE_TYPES)]);

function extensionOf(fileName: string): string {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
}

/** İzin verilen türse dosya türünü, değilse null döner */
export function announcementMime(kind: AnnouncementFileKind, fileName: string): string | null {
  return TYPES[kind][extensionOf(fileName)] ?? null;
}

export function isInlineMime(mimeType: string): boolean {
  return INLINE_TYPES.has(mimeType);
}

export function newAnnouncementStoredName(originalName: string): string {
  const ext = extensionOf(originalName);
  return ext ? `${randomUUID()}.${ext}` : randomUUID();
}

export function announcementFilePath(storedName: string): string {
  // basename: adın içinde "../" olsa bile klasör dışına çıkılmaz
  return path.join(ANNOUNCEMENT_UPLOAD_DIR, path.basename(storedName));
}

export async function removeAnnouncementFile(storedName: string | null | undefined): Promise<void> {
  if (!storedName) return;
  try {
    await unlink(announcementFilePath(storedName));
  } catch {
    // Dosya zaten yoksa sorun değil
  }
}

/* ---------- Dosya bağlantısı ---------- */

/**
 * <img src> ve yeni sekmede açılan PDF "Authorization" başlığı gönderemez.
 * Duyuruyu görebilen kişiye listede, yalnızca o dosyayı açan süreli bir
 * bağlantı verilir.
 */
const FILE_LINK_TTL_SECONDS = 6 * 60 * 60;
const FILE_LINK_AUDIENCE = "announcement-file";

export type AnnouncementFileLink = {
  announcementId: number;
  /** Dosya değişince ya da silinince eski bağlantı çalışmaz */
  storedName: string;
};

export function signAnnouncementFileToken(payload: AnnouncementFileLink): string {
  return jwt.sign(payload, env.jwtSecret, {
    audience: FILE_LINK_AUDIENCE,
    expiresIn: FILE_LINK_TTL_SECONDS,
  });
}

export function verifyAnnouncementFileToken(token: string): AnnouncementFileLink | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret, { audience: FILE_LINK_AUDIENCE });
    if (
      typeof payload === "object" &&
      payload !== null &&
      typeof payload.announcementId === "number" &&
      typeof payload.storedName === "string"
    ) {
      return { announcementId: payload.announcementId, storedName: payload.storedName };
    }
  } catch {
    // Süresi dolmuş ya da bozuk bağlantı
  }
  return null;
}
