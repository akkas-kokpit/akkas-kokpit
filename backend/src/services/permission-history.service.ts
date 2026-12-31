import { prisma } from "../config/env.js";
import { AuditModule, type Prisma } from "../generated/prisma/client.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/**
 * Yetkilendirme → Geçmiş: rol, kişi yetkisi ve ekip değişikliklerinin işlem
 * kayıtları (AuditLog). Kayıtlar metin olarak tutulur; aşağıdaki başlangıçlar
 * hem yazarken hem süzerken kullanılır, eski kayıtlarla aynı kalmalıdır.
 */
export const USER_ACCESS_PREFIX = "Kişinin yetkileri güncellendi: ";
export const DENIED_PREFIX = "Reddedilen deneme: ";
export const EXPORT_PREFIX = "Yetki matrisi Excel'e aktarıldı";

const PAGE_SIZE = 50;

export type PermissionHistoryKind = "people" | "roles" | "teams" | "denied" | "export";

export type PermissionHistoryFilter = {
  kind?: PermissionHistoryKind;
  /** Değişikliği yapan */
  actorId?: number;
  /** Yetkisi değişen kişi (ya da ekibe girip çıkan) */
  personId?: number;
  /** Türkiye tarihi, YYYY-AA-GG (ikisi de dahil) */
  from?: string;
  to?: string;
  /** Bu kayıttan eskiler (sayfalama) */
  before?: number;
};

/** Türkiye'de günün başlangıcı (UTC+3, yaz saati yok) */
const dayStart = (day: string) => new Date(`${day}T00:00:00+03:00`);
const DAY_MS = 24 * 60 * 60 * 1000;

function kindWhere(kind: PermissionHistoryKind): Prisma.AuditLogWhereInput {
  switch (kind) {
    case "people":
      return { module: AuditModule.PERMISSION, details: { startsWith: USER_ACCESS_PREFIX } };
    case "roles":
      return { module: AuditModule.PERMISSION, details: { startsWith: "Rol " } };
    case "teams":
      return { module: AuditModule.TEAM, details: { startsWith: "Ekip " } };
    case "denied":
      return { details: { startsWith: DENIED_PREFIX } };
    case "export":
      return { details: { startsWith: EXPORT_PREFIX } };
  }
}

export async function listPermissionHistory(filter: PermissionHistoryFilter) {
  const and: Prisma.AuditLogWhereInput[] = [
    { module: { in: [AuditModule.PERMISSION, AuditModule.TEAM] } },
  ];

  if (filter.kind) and.push(kindWhere(filter.kind));
  if (filter.actorId) and.push({ userId: filter.actorId });
  if (filter.from) and.push({ createdAt: { gte: dayStart(filter.from) } });
  if (filter.to) and.push({ createdAt: { lt: new Date(dayStart(filter.to).getTime() + DAY_MS) } });
  if (filter.before) and.push({ id: { lt: filter.before } });

  if (filter.personId) {
    const person = await prisma.user.findUnique({
      where: { id: filter.personId },
      select: { firstName: true, lastName: true },
    });
    if (!person) {
      throw new AppError("Kişi bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "USER_NOT_FOUND",
      });
    }
    and.push({
      OR: [
        // Kişinin kendi yetkileri: numarasıyla (adı sonradan değişse de bulunur)
        {
          module: AuditModule.PERMISSION,
          entityId: String(filter.personId),
          details: { startsWith: USER_ACCESS_PREFIX },
        },
        // Ekip kayıtlarında ve reddedilen denemelerde kişi yalnız adıyla geçer
        {
          AND: [
            { details: { contains: `${person.firstName} ${person.lastName}` } },
            { NOT: { details: { startsWith: USER_ACCESS_PREFIX } } },
          ],
        },
      ],
    });
  }

  const rows = await prisma.auditLog.findMany({
    where: { AND: and },
    orderBy: { id: "desc" },
    take: PAGE_SIZE + 1,
    // IP adresi bilerek dönmez: ekranda gerekmiyor (KVKK)
    select: {
      id: true,
      createdAt: true,
      details: true,
      user: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  return {
    items: rows.slice(0, PAGE_SIZE).map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      details: row.details ?? "",
      actor: row.user,
    })),
    hasMore: rows.length > PAGE_SIZE,
  };
}
