import type { NextFunction, Request, Response } from "express";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { DENIED_PREFIX } from "../services/permission-history.service.js";
import { auditUserName, writeAudit } from "../utils/audit.js";

/** Yetki kuralına takılan denemeler (eksik / hatalı form bilgisi sayılmaz) */
const REASONS: Record<string, string> = {
  FORBIDDEN: "yetki verme izni yok",
  CANNOT_CHANGE_OWN_ACCESS: "kendi yetkisini değiştirmek istedi",
  CANNOT_CHANGE_OWN_ROLE: "kendi rolünden \"Yetki ver\" iznini kaldırmak istedi",
  ADMIN_ONLY: "Admin rolüne ya da Admin olan birine dokunmak istedi",
  SYSTEM_ROLE_LOCKED: "Admin rolünü değiştirmek istedi",
};

async function targetOf(req: Request, module: AuditModule): Promise<{ id: number | null; text: string }> {
  const match = /^\/(users\/)?(\d+)\/?$/.exec(req.path);
  const id = match ? Number(match[2]) : null;
  if (module === AuditModule.TEAM) {
    if (!id) return { id, text: "yeni ekip" };
    const team = await prisma.team.findUnique({ where: { id }, select: { name: true } });
    return { id, text: `${team?.name ?? `#${id}`} ekibi` };
  }
  if (!id) return { id, text: "yeni rol" };
  if (match?.[1]) return { id, text: `${await auditUserName(id)} yetkileri` };
  const role = await prisma.role.findUnique({ where: { id }, select: { name: true } });
  return { id, text: `${role?.name ?? `#${id}`} rolü` };
}

/**
 * Router'ın en sonuna konur: yetki kuralı yüzünden reddedilen değiştirme
 * denemelerini işlem kaydına yazar, hatayı olduğu gibi iletir. Yalnız okuma
 * istekleri yazılmaz.
 */
export const auditDeniedPermission =
  (module: AuditModule) =>
  (error: unknown, req: Request, _res: Response, next: NextFunction): void => {
    next(error);

    const reason = error instanceof AppError ? REASONS[error.code] : undefined;
    if (!reason || !req.user || req.method === "GET") return;

    const userId = req.user.id;
    const ipAddress = req.ip;
    const action = req.method === "DELETE" ? AuditAction.DELETE : AuditAction.UPDATE;
    void targetOf(req, module)
      .then((target) =>
        writeAudit({
          userId,
          action,
          module,
          entityId: target.id,
          details: `${DENIED_PREFIX}${target.text} — ${reason}`,
          ipAddress,
        }),
      )
      .catch((err) => console.error("Reddedilen yetki denemesi yazılamadı:", err));
  };
