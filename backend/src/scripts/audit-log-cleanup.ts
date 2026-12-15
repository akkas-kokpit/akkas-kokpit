import { prisma } from "../config/env.js";
import { AuditModule } from "../generated/prisma/client.js";

/**
 * KVKK saklama süresi: belirtilen günden eski işlem kayıtlarını (AuditLog) siler.
 *
 * Yalnızca Tuba'nın sayfalarının modüllerine dokunur; diğer modüllerin
 * kayıtları (Personel, Ziyaretçi, Kargo...) kendi sahiplerinin kararına kalır.
 *
 * Kullanım:
 *   npx tsx src/scripts/audit-log-cleanup.ts 730          -> sadece sayar, silmez
 *   npx tsx src/scripts/audit-log-cleanup.ts 730 --apply  -> siler
 *
 * Gün sayısını şirketin saklama kararına göre verin (ör. 2 yıl = 730).
 */
const MODULES: AuditModule[] = [
  AuditModule.DAILY_REPORT,
  AuditModule.LEAVE,
  AuditModule.TEAM,
  AuditModule.PERMISSION,
  AuditModule.SALES_VISIT,
  AuditModule.VEHICLE,
  AuditModule.CUSTOMER,
  AuditModule.RECEIVABLE,
  AuditModule.TRAINING,
  AuditModule.NOTIFICATION,
];

async function main() {
  const args = process.argv.slice(2);
  const days = Number(args.find((arg) => /^\d+$/.test(arg)));
  const apply = args.includes("--apply");

  if (!Number.isInteger(days) || days < 180) {
    console.error(
      "Gün sayısı verin (en az 180). Örnek: npx tsx src/scripts/audit-log-cleanup.ts 730",
    );
    process.exitCode = 1;
    return;
  }

  const before = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const where = { module: { in: MODULES }, createdAt: { lt: before } };

  const count = await prisma.auditLog.count({ where });
  console.info(
    `${before.toISOString().slice(0, 10)} öncesine ait ${count} işlem kaydı bulundu (${days} günden eski).`,
  );

  if (!apply) {
    console.info("Silinmedi. Silmek için komutun sonuna --apply ekleyin.");
    return;
  }

  const { count: deleted } = await prisma.auditLog.deleteMany({ where });
  console.info(`${deleted} işlem kaydı silindi.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
