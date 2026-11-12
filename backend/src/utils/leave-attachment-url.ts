import jwt from "jsonwebtoken";

import { env } from "../config/env.js";

const API_PUBLIC_URL = (
  process.env.API_PUBLIC_URL ?? `http://localhost:${env.port}`
).replace(/\/$/, "");

const FILE_TOKEN_TTL = "2h";
/** Rapor eklerinden ayrı: bir izin dosyasının anahtarı rapor dosyasını açamaz */
const FILE_TOKEN_PURPOSE = "leave-file";

type FileTokenPayload = {
  purpose: string;
  attachmentId: number;
  viewerId: number;
};

/** İzin belgesinin (ör. sağlık raporu) kısa süreli indirme adresi */
export function createLeaveAttachmentUrl(
  attachmentId: number,
  viewerId: number,
): string {
  const payload: FileTokenPayload = {
    purpose: FILE_TOKEN_PURPOSE,
    attachmentId,
    viewerId,
  };
  const token = jwt.sign(payload, env.jwtSecret, { expiresIn: FILE_TOKEN_TTL });

  return `${API_PUBLIC_URL}/api/daily-reports/leaves/attachments/${attachmentId}/file?token=${encodeURIComponent(token)}`;
}

/** Anahtar bu izin dosyası için geçerliyse isteyen kişinin id'sini döner. */
export function verifyLeaveAttachmentToken(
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
