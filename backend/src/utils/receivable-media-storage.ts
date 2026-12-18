import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";

/**
 * Cari Borçlar: Kokpit'ten WhatsApp ile gönderilen dosyalar (ekstre, dekont, görsel).
 * Sunucuda kalıcı /app/uploads altına düşer (Docker'da çalışma klasörü /app).
 * Kopyası sohbette tekrar açılabilsin diye saklanır; WhatsApp'a Kapso üzerinden yüklenir.
 */
export const RECEIVABLE_MEDIA_DIR = path.resolve(process.env.RECEIVABLE_MEDIA_DIR ?? "uploads/receivables");
mkdirSync(RECEIVABLE_MEDIA_DIR, { recursive: true });

/** WhatsApp sınırları: görsel 5 MB, belge 100 MB (Kokpit'te 16 MB ile sınırlı) */
export const RECEIVABLE_IMAGE_MAX = 5 * 1024 * 1024;
export const RECEIVABLE_MEDIA_MAX = 16 * 1024 * 1024;

const IMAGES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
const DOCUMENTS: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
};

const extensionOf = (name: string) => {
  const ext = path.extname(name).slice(1).toLowerCase();
  return /^[a-z0-9]{1,10}$/.test(ext) ? ext : "";
};

/** Dosya türü: görsel (WhatsApp'ta resim olarak) ya da belge; desteklenmiyorsa null */
export function receivableMediaKind(name: string): { type: "image" | "document"; mime: string } | null {
  const ext = extensionOf(name);
  if (IMAGES[ext]) return { type: "image", mime: IMAGES[ext] };
  if (DOCUMENTS[ext]) return { type: "document", mime: DOCUMENTS[ext] };
  return null;
}

export const newReceivableMediaName = (original: string) => `${randomUUID()}${extensionOf(original) ? `.${extensionOf(original)}` : ""}`;

/** Kayıttaki ad yalnız bizim ürettiğimiz biçimde olabilir (klasör dışına çıkılmasın) */
export function receivableMediaPath(storedName: string): string | null {
  if (!/^[0-9a-f-]{36}(\.[a-z0-9]{1,10})?$/.test(storedName)) return null;
  return path.join(RECEIVABLE_MEDIA_DIR, storedName);
}

/** Tarayıcıda açılabilenler; diğerleri indirilir */
export const isInlineMime = (mime: string) => mime === "application/pdf" || mime.startsWith("image/");
