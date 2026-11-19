import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Tekliflerin dosyaları: yüklenen Word şablonları, oluşturulan teklif ve
 * sözleşme Word'leri ve PDF'leri. Statik olarak dışarı açılmaz; dosyalar
 * yetki kontrolünden geçen uç noktalardan verilir.
 */
export const OFFER_FILE_DIR = path.resolve(process.env.OFFER_FILE_DIR ?? "uploads/offers");

mkdirSync(OFFER_FILE_DIR, { recursive: true });

/** Kodla birlikte gelen hazır şablonlar (storedName "asset:dosya.docx") */
const ASSET_DIR = path.resolve(
  process.env.OFFER_TEMPLATE_ASSET_DIR ?? "assets/offer-templates",
);
const ASSET_PREFIX = "asset:";

export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const PDF_MIME = "application/pdf";

function filePath(storedName: string): string {
  if (storedName.startsWith(ASSET_PREFIX)) {
    return path.join(ASSET_DIR, path.basename(storedName.slice(ASSET_PREFIX.length)));
  }
  // basename: adın içinde "../" olsa bile klasör dışına çıkılmaz.
  return path.join(OFFER_FILE_DIR, path.basename(storedName));
}

export async function readOfferFile(storedName: string): Promise<Buffer> {
  return readFile(filePath(storedName));
}

export async function saveOfferFile(
  buffer: Buffer,
  extension: "docx" | "pdf",
): Promise<string> {
  const storedName = `${randomUUID()}.${extension}`;
  await writeFile(filePath(storedName), buffer);
  return storedName;
}

/** Hazır şablonlar silinmez; dosya zaten yoksa sorun değil. */
export async function removeOfferFile(storedName: string | null | undefined): Promise<void> {
  if (!storedName || storedName.startsWith(ASSET_PREFIX)) return;
  try {
    await unlink(filePath(storedName));
  } catch {
    // Dosya zaten yok
  }
}
