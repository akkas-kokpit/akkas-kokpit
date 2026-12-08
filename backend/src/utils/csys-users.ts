import { prisma } from "../config/env.js";
import { collectPermissions, PERMISSION_SOURCES } from "./effective-permissions.js";

/** ÇSYS'yi kullanan (Mesai Takibim izni verilmiş) kişilerin izni */
export const CSYS_PERMISSION = "pdks:manage";

/**
 * ÇSYS'ye tabi aktif kullanıcılar: "Kendi mesai ve mola kayıtlarını yönet"
 * izni rolünden, ekip rolünden ya da kişiye özel verilmiş olanlar. Tüm Personel
 * Takibi, aylık Excel ve geç kalma uyarıları yalnızca bu kişileri kapsar;
 * izni olmayan kişi "gelmedi" ya da "geç kaldı" sayılmaz.
 */
export async function findCsysUserIds(): Promise<Set<number>> {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, ...PERMISSION_SOURCES },
  });
  return new Set(
    users
      .filter((user) => (collectPermissions(user) as string[]).includes(CSYS_PERMISSION))
      .map((user) => user.id),
  );
}
