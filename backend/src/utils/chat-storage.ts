import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { copyFile, unlink } from "node:fs/promises";
import path from "node:path";

import jwt from "jsonwebtoken";

import { env } from "../config/env.js";

/**
 * KİS mesaj ekleri. Sunucuda /app/uploads kalıcı klasörünün altına düşer
 * (duyuru dosyalarıyla aynı yer: Docker'da çalışma klasörü /app).
 */
export const CHAT_UPLOAD_DIR = path.resolve(process.env.CHAT_UPLOAD_DIR ?? "uploads/chat");

mkdirSync(CHAT_UPLOAD_DIR, { recursive: true });

/** Dosya başına en fazla 20 MB; video en fazla 50 MB */
export const CHAT_MAX_FILE_SIZE = 20 * 1024 * 1024;
export const CHAT_MAX_VIDEO_SIZE = 50 * 1024 * 1024;

/** Bir mesajda en fazla dosya sayısı */
export const CHAT_MAX_FILES = 5;

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

const AUDIO_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  wav: "audio/wav",
  weba: "audio/webm",
};

const VIDEO_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

const FILE_TYPES: Record<string, string> = {
  ...IMAGE_TYPES,
  ...AUDIO_TYPES,
  ...VIDEO_TYPES,
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  csv: "text/csv",
  zip: "application/zip",
};

/** Tarayıcıda açılabilen türler; diğerleri (Word, Excel…) her zaman indirilir */
const INLINE_TYPES = new Set([
  "application/pdf",
  ...Object.values(IMAGE_TYPES),
  ...Object.values(AUDIO_TYPES),
  ...Object.values(VIDEO_TYPES),
  "audio/webm",
]);

function extensionOf(fileName: string): string {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
}

/**
 * İzin verilen türse dosya türünü, değilse null döner. ".webm" ve ".mp4"
 * hem ses hem video olabilir: tarayıcının bildirdiği tür "audio/..." ise ses sayılır
 * (sesli mesaj kayıtları).
 */
export function chatMime(fileName: string, clientMime?: string | null): string | null {
  const ext = extensionOf(fileName);
  const mime = FILE_TYPES[ext] ?? null;
  if (mime && clientMime?.startsWith("audio/") && (ext === "webm" || ext === "mp4")) {
    return ext === "webm" ? "audio/webm" : "audio/mp4";
  }
  return mime;
}

export function isChatAudioMime(mimeType: string): boolean {
  return mimeType.startsWith("audio/");
}

export function isChatVideoMime(mimeType: string): boolean {
  return mimeType.startsWith("video/");
}

export function isChatInlineMime(mimeType: string): boolean {
  return INLINE_TYPES.has(mimeType);
}

export function isChatImageMime(mimeType: string): boolean {
  return Object.values(IMAGE_TYPES).includes(mimeType);
}

export function newChatStoredName(originalName: string): string {
  const ext = extensionOf(originalName);
  return ext ? `${randomUUID()}.${ext}` : randomUUID();
}

export function chatFilePath(storedName: string): string {
  // basename: adın içinde "../" olsa bile klasör dışına çıkılmaz
  return path.join(CHAT_UPLOAD_DIR, path.basename(storedName));
}

export async function removeChatFile(storedName: string | null | undefined): Promise<void> {
  if (!storedName) return;
  try {
    await unlink(chatFilePath(storedName));
  } catch {
    // Dosya zaten yoksa sorun değil
  }
}

/** İletilen mesajın eki: dosya kopyalanır (asıl mesaj silinse de iletilen kalır) */
export async function copyChatFile(storedName: string, fileName: string): Promise<string> {
  const next = newChatStoredName(fileName);
  await copyFile(chatFilePath(storedName), chatFilePath(next));
  return next;
}

/* ---------- Grup fotoğrafı ---------- */

/** Grup fotoğrafı en fazla 5 MB; yalnızca PNG, JPG, WebP */
export const CHAT_PHOTO_MAX_SIZE = 5 * 1024 * 1024;

export function isChatPhotoName(fileName: string): boolean {
  return ["png", "jpg", "jpeg", "webp"].includes(extensionOf(fileName));
}

const PHOTO_LINK_AUDIENCE = "chat-photo";

export type ChatPhotoLink = { conversationId: number; storedName: string };

export function signChatPhotoToken(payload: ChatPhotoLink): string {
  return jwt.sign(payload, env.jwtSecret, { audience: PHOTO_LINK_AUDIENCE, expiresIn: 6 * 60 * 60 });
}

export function verifyChatPhotoToken(token: string): ChatPhotoLink | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret, { audience: PHOTO_LINK_AUDIENCE });
    if (
      typeof payload === "object" &&
      payload !== null &&
      typeof payload.conversationId === "number" &&
      typeof payload.storedName === "string"
    ) {
      return { conversationId: payload.conversationId, storedName: payload.storedName };
    }
  } catch {
    // Süresi dolmuş ya da bozuk bağlantı
  }
  return null;
}

/* ---------- Dosya bağlantısı ---------- */

/**
 * <img src> ve yeni sekmede açılan PDF "Authorization" başlığı gönderemez.
 * Sohbetin üyesine, mesaj listesinde yalnızca o dosyayı açan süreli bir
 * bağlantı verilir.
 */
const FILE_LINK_TTL_SECONDS = 6 * 60 * 60;
const FILE_LINK_AUDIENCE = "chat-file";

export type ChatFileLink = {
  attachmentId: number;
  /** Dosya silinince eski bağlantı çalışmaz */
  storedName: string;
};

export function signChatFileToken(payload: ChatFileLink): string {
  return jwt.sign(payload, env.jwtSecret, {
    audience: FILE_LINK_AUDIENCE,
    expiresIn: FILE_LINK_TTL_SECONDS,
  });
}

export function verifyChatFileToken(token: string): ChatFileLink | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret, { audience: FILE_LINK_AUDIENCE });
    if (
      typeof payload === "object" &&
      payload !== null &&
      typeof payload.attachmentId === "number" &&
      typeof payload.storedName === "string"
    ) {
      return { attachmentId: payload.attachmentId, storedName: payload.storedName };
    }
  } catch {
    // Süresi dolmuş ya da bozuk bağlantı
  }
  return null;
}
