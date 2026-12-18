import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Checkup raporlarının (Word sürümleri ve onaylı PDF'ler) saklandığı klasör.
 * Statik olarak dışarı açılmaz; dosyalar yetki kontrolünden geçen uç noktadan verilir.
 */
export const CHECKUP_REPORT_DIR = path.resolve(
  process.env.CHECKUP_REPORT_DIR ?? "uploads/checkup-reports",
);

mkdirSync(CHECKUP_REPORT_DIR, { recursive: true });

/** Yüklenen Word dosyası için üst sınır (sabit rapor görsellerle ~3 MB) */
export const REPORT_MAX_SIZE = 30 * 1024 * 1024;

export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function newReportStoredName(extension: "docx" | "pdf"): string {
  return `${randomUUID()}.${extension}`;
}

export function reportFilePath(storedName: string): string {
  // basename: adın içinde "../" olsa bile klasör dışına çıkılmaz.
  return path.join(CHECKUP_REPORT_DIR, path.basename(storedName));
}

export async function saveReportFile(
  buffer: Buffer,
  extension: "docx" | "pdf",
): Promise<{ storedName: string; size: number }> {
  const storedName = newReportStoredName(extension);
  await writeFile(reportFilePath(storedName), buffer);
  return { storedName, size: buffer.length };
}

export async function removeReportFile(storedName: string): Promise<void> {
  try {
    await unlink(reportFilePath(storedName));
  } catch {
    // Dosya zaten yoksa sorun değil.
  }
}

/** "ABC Ltd. Şti." → dosya adında kullanılabilir hali */
export function safeFileBaseName(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|\u0000-\u001F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "Firma"
  );
}

export class PdfConverterMissingError extends Error {}

/**
 * PDF çevirme servisi (Gotenberg). LibreOffice'i kendi içinde çalıştıran,
 * Docker'da ayrı duran hazır bir servistir; backend Word dosyasını ona
 * gönderir, PDF'i geri alır. Yerelde de sunucuda da aynı şekilde çalışır.
 *
 * Yerel: backend/compose.yaml → http://localhost:3005
 * Sunucu: compose.*.yml → http://gotenberg:3000
 */
const GOTENBERG_URL = (process.env.GOTENBERG_URL ?? "http://localhost:3005").replace(
  /\/+$/,
  "",
);

/** 100 sayfalık rapor birkaç saniyede çevrilir; bu süre sadece takılmalara karşı */
const CONVERT_TIMEOUT_MS = 180_000;

/**
 * Word dosyasını Gotenberg ile PDF'e çevirir ve rapor klasörüne kaydeder.
 * Servis çalışmıyorsa PdfConverterMissingError fırlatır.
 */
export async function convertDocxToPdf(
  docxStoredName: string,
): Promise<{ storedName: string; size: number }> {
  const docx = await readFile(reportFilePath(docxStoredName));
  return saveReportFile(await convertDocxBufferToPdf(docx), "pdf");
}

/**
 * Word dosyasını (bellekteki haliyle) Gotenberg ile PDF'e çevirir.
 * Teklifler de bunu kullanır. Servis çalışmıyorsa PdfConverterMissingError fırlatır.
 */
export async function convertDocxBufferToPdf(docx: Buffer): Promise<Buffer> {
  return convertOfficeBufferToPdf(docx, "rapor.docx", DOCX_MIME);
}

/**
 * Office dosyasını (Word, Excel) Gotenberg ile PDF'e çevirir; tür dosya
 * adının uzantısından anlaşılır. İSG ziyaret programı Excel'i de bununla
 * PDF olur. Servis çalışmıyorsa PdfConverterMissingError fırlatır.
 */
export async function convertOfficeBufferToPdf(
  file: Buffer,
  fileName: string,
  mimeType: string,
): Promise<Buffer> {
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(file)], { type: mimeType }), fileName);

  let response: Response;
  try {
    response = await fetch(`${GOTENBERG_URL}/forms/libreoffice/convert`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(CONVERT_TIMEOUT_MS),
    });
  } catch (error) {
    if ((error as Error).name === "TimeoutError") {
      throw new Error("PDF çevirme zaman aşımına uğradı.");
    }
    // Bağlantı kurulamadı: servis kapalı ya da adres yanlış
    throw new PdfConverterMissingError(
      `PDF servisine (${GOTENBERG_URL}) ulaşılamadı: ${(error as Error).message}`,
    );
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 500);
    throw new Error(`PDF servisi ${response.status} hatası verdi: ${detail}`);
  }

  const pdf = Buffer.from(await response.arrayBuffer());
  if (pdf.subarray(0, 5).toString() !== "%PDF-") {
    throw new Error("PDF servisinden gelen dosya PDF değil.");
  }

  return pdf;
}
