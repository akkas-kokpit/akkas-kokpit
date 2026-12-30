import type { Request } from "express";

import type { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { writeAudit } from "./audit.js";

/**
 * İşlem kaydı için bilgi okur (kaydın önceki hali, kişi ve firma adları).
 * Okunamazsa null döner; kullanıcının yaptığı işlem bundan etkilenmez.
 */
export async function auditSafe<T>(read: () => T | Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    console.error("İşlem kaydı için bilgi okunamadı:", error);
    return null;
  }
}

/**
 * Bir ekranın işlem kaydını yazan fonksiyonu verir. Ayrıntı null dönerse
 * (gerçekte bir şey değişmediyse) kayıt yazılmaz.
 */
export function auditFor(module: AuditModule) {
  return async (
    req: Request<never> | Request,
    action: AuditAction,
    entityId: number | null | undefined,
    details: string | null | (() => string | null | Promise<string | null>),
  ): Promise<void> => {
    const text = typeof details === "function" ? await auditSafe(details) : details;
    if (!text) return;
    await writeAudit({
      userId: req.user?.id ?? null,
      action,
      module,
      entityId,
      details: text,
      ipAddress: req.ip,
    });
  };
}
