import jwt from "jsonwebtoken";

import { env } from "../config/env.js";

const API_PUBLIC_URL = (
  process.env.API_PUBLIC_URL ?? `http://localhost:${env.port}`
).replace(/\/$/, "");

const FILE_TOKEN_TTL = "2h";
/** Rapor ve izin eklerinden ayrı: bir ziyaret dosyasının anahtarı başka dosyayı açamaz */
const FILE_TOKEN_PURPOSE = "sales-visit-file";

type FileTokenPayload = {
  purpose: string;
  attachmentId: number;
  viewerId: number;
};

/** Ziyaret dosyasının (ör. teklif) kısa süreli indirme adresi */
export function createSalesVisitAttachmentUrl(
  attachmentId: number,
  viewerId: number,
): string {
  const payload: FileTokenPayload = {
    purpose: FILE_TOKEN_PURPOSE,
    attachmentId,
    viewerId,
  };
  const token = jwt.sign(payload, env.jwtSecret, { expiresIn: FILE_TOKEN_TTL });

  return `${API_PUBLIC_URL}/api/sales-visits/attachments/${attachmentId}/file?token=${encodeURIComponent(token)}`;
}

/** Anahtar bu ziyaret dosyası için geçerliyse isteyen kişinin id'sini döner. */
export function verifySalesVisitAttachmentToken(
  token: string,
  attachmentId: number,
): number | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret) as Partial<FileTokenPayload>;

    if (
      payload.purpose !== FILE_TOKEN_PURPOSE ||
      payload.attachmentId !== attachmentId ||
      typeof payload.viewerId !== "number"
    ) {
      return null;
    }

    return payload.viewerId;
  } catch {
    return null;
  }
}
