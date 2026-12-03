import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink } from "node:fs/promises";
import path from "node:path";

import jwt from "jsonwebtoken";

import { env } from "../config/env.js";

/**
 * Eğitim videoları ve kılavuzlarının klasörü. Sunucuda /app/uploads
 * kalıcı klasörünün altına düşer (Docker'da çalışma klasörü /app).
 */
export const TRAINING_UPLOAD_DIR = path.resolve(
  process.env.TRAINING_UPLOAD_DIR ?? "uploads/trainings",
);

mkdirSync(TRAINING_UPLOAD_DIR, { recursive: true });

export type TrainingFileKind = "video" | "guide";

/** Video en fazla 300 MB, kılavuz (PDF) en fazla 30 MB */
export const TRAINING_MAX_SIZE: Record<TrainingFileKind, number> = {
  video: 300 * 1024 * 1024,
  guide: 30 * 1024 * 1024,
};

/** Tarayıcıların kendi oynatıcısında açabildiği türler */
const MIME_BY_EXTENSION: Record<TrainingFileKind, Record<string, string>> = {
  video: { mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm" },
  guide: { pdf: "application/pdf" },
};

function extensionOf(fileName: string): string {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
}

/** İzin verilen türse dosya türünü, değilse null döner */
export function trainingMime(
  kind: TrainingFileKind,
  fileName: string,
): string | null {
  return MIME_BY_EXTENSION[kind][extensionOf(fileName)] ?? null;
}

export function newTrainingStoredName(originalName: string): string {
  const ext = extensionOf(originalName);
  return ext ? `${randomUUID()}.${ext}` : randomUUID();
}

export function trainingFilePath(storedName: string): string {
  // basename: adın içinde "../" olsa bile klasör dışına çıkılmaz
  return path.join(TRAINING_UPLOAD_DIR, path.basename(storedName));
}

export async function removeTrainingFile(
  storedName: string | null | undefined,
): Promise<void> {
  if (!storedName) return;
  try {
    await unlink(trainingFilePath(storedName));
  } catch {
    // Dosya zaten yoksa sorun değil
  }
}

/* ---------- Dosya bağlantısı ---------- */

/**
 * Video oynatıcı (<video src>) ve yeni sekmede açılan PDF, isteğe
 * "Authorization" başlığı ekleyemez. Bu yüzden yetki kontrolünden sonra
 * yalnızca o dosyayı açan, süreli bir bağlantı üretilir.
 */
const FILE_LINK_TTL_SECONDS = 6 * 60 * 60;
const FILE_LINK_AUDIENCE = "training-file";

type FileLinkPayload = {
  topicId: number;
  kind: TrainingFileKind;
  /** Dosya değişince eski bağlantı çalışmaz */
  storedName: string;
};

export function signTrainingFileToken(payload: FileLinkPayload): string {
  return jwt.sign(payload, env.jwtSecret, {
    audience: FILE_LINK_AUDIENCE,
    expiresIn: FILE_LINK_TTL_SECONDS,
  });
}

export function verifyTrainingFileToken(token: string): FileLinkPayload | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret, {
      audience: FILE_LINK_AUDIENCE,
    });

    if (
      typeof payload === "object" &&
      payload !== null &&
      typeof payload.topicId === "number" &&
      (payload.kind === "video" || payload.kind === "guide") &&
      typeof payload.storedName === "string"
    ) {
      return {
        topicId: payload.topicId,
        kind: payload.kind,
        storedName: payload.storedName,
      };
    }
  } catch {
    // Süresi dolmuş ya da bozuk bağlantı
  }

  return null;
}
