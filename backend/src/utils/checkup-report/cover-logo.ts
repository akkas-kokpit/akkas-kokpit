import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";

import { reportFilePath } from "./storage.js";

/**
 * Rapor kapağındaki firma logosu. Dosya, raporlarla aynı klasörde
 * (CHECKUP_REPORT_DIR) saklanır; dışarıya açık değildir.
 */

/** Logo için üst sınır */
export const COVER_LOGO_MAX_SIZE = 2 * 1024 * 1024;

export type CoverLogoMime = "image/png" | "image/jpeg";

/** Dosyanın gerçekten PNG ya da JPEG olup olmadığına içeriğinden bakar (uzantıya değil) */
export function detectCoverLogoType(buffer: Buffer): CoverLogoMime | null {
  if (
    buffer.length > 8 &&
    buffer[0] === 0x89 &&
    buffer.toString("ascii", 1, 4) === "PNG"
  ) {
    return "image/png";
  }
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}

export async function saveCoverLogo(buffer: Buffer, mimeType: CoverLogoMime): Promise<string> {
  const storedName = `logo-${randomUUID()}.${mimeType === "image/png" ? "png" : "jpg"}`;
  await writeFile(reportFilePath(storedName), buffer);
  return storedName;
}
