import ExcelJS from "exceljs";

import { prisma } from "../config/env.js";
import { normalizeEmail } from "../utils/normalize-email.js";

/**
 * Excel'deki listeye göre kişilere modül atar.
 *
 * Excel sütunları: E-Posta | Modüller
 *   Modüller: virgülle ayrılmış modül kodları (örn. "SATIS, CHECKUP").
 *   Boş bırakılırsa kişinin tüm modülleri kaldırılır.
 *
 * Excel'de yer alan her kişinin modülleri, listedekilerle birebir aynı olacak
 * şekilde güncellenir. Excel'de olmayan kişilere dokunulmaz.
 *
 * Kullanım: npx tsx src/scripts/assign-modules.ts moduller.xlsx [--apply]
 * --apply yazılmazsa sadece ön kontrol yapılır, veritabanına yazılmaz.
 */
async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const filePath = args.find((arg) => arg !== "--apply");

  if (!filePath) {
    throw new Error(
      "Kullanım: npx tsx src/scripts/assign-modules.ts moduller.xlsx [--apply]",
    );
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);

  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error("Excel sayfası bulunamadı.");

  const headers = ["E-Posta", "Modüller"];

  headers.forEach((header, index) => {
    if (sheet.getRow(1).getCell(index + 1).text.trim() !== header) {
      throw new Error(`${index + 1}. sütun başlığı "${header}" olmalı.`);
    }
  });

  const rows: { rowNumber: number; email: string; codes: string[] }[] = [];
  const seen = new Set<string>();
  const errors: string[] = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const email = normalizeEmail(row.getCell(1).text.trim());
    const rawModules = row.getCell(2).text.trim();

    if (!email && !rawModules) return;

    if (!/^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/.test(email)) {
      errors.push(`Satır ${rowNumber}: Geçersiz veya eksik e-posta.`);
    }

    if (seen.has(email)) {
      errors.push(`Satır ${rowNumber}: Tekrar eden e-posta: ${email}`);
    }
    seen.add(email);

    const codes = Array.from(
      new Set(
        rawModules
          .split(/[,;]/)
          .map((code) => code.trim().toUpperCase())
          .filter(Boolean),
      ),
    );

    rows.push({ rowNumber, email, codes });
  });

  if (!rows.length) throw new Error("Excel'de kişi bulunamadı.");

  const [users, modules] = await Promise.all([
    prisma.user.findMany({
      where: { email: { in: rows.map((row) => row.email) } },
      select: {
        id: true,
        email: true,
        modules: { select: { module: { select: { id: true, code: true } } } },
      },
    }),
    prisma.module.findMany({ select: { id: true, code: true } }),
  ]);

  const userByEmail = new Map(
    users.map((user) => [normalizeEmail(user.email), user]),
  );
  const moduleIdByCode = new Map(modules.map((module) => [module.code, module.id]));

  rows.forEach((row) => {
    if (!userByEmail.has(row.email)) {
      errors.push(`Satır ${row.rowNumber}: Kullanıcı bulunamadı: ${row.email}`);
    }
    row.codes.forEach((code) => {
      if (!moduleIdByCode.has(code)) {
        errors.push(`Satır ${row.rowNumber}: Tanımsız modül kodu: ${code}`);
      }
    });
  });

  if (errors.length) {
    throw new Error(errors.join("\n"));
  }

  const changes = rows
    .map((row) => {
      const user = userByEmail.get(row.email)!;
      const current = user.modules.map((item) => item.module.code);
      return {
        userId: user.id,
        email: row.email,
        desiredIds: row.codes.map((code) => moduleIdByCode.get(code)!),
        added: row.codes.filter((code) => !current.includes(code)),
        removed: current.filter((code) => !row.codes.includes(code)),
      };
    })
    .filter((change) => change.added.length || change.removed.length);

  const target = new URL(process.env.DATABASE_URL!);
  console.log(`Hedef: ${target.host}${target.pathname}`);
  console.log(`Excel: ${rows.length} kişi`);
  console.log(`Değişecek: ${changes.length} kişi`);

  changes.forEach((change) => {
    const parts = [
      ...change.added.map((code) => `+${code}`),
      ...change.removed.map((code) => `-${code}`),
    ];
    console.log(`  ${change.email}: ${parts.join(" ")}`);
  });

  if (!apply) {
    console.log("Ön kontrol tamamlandı. Veritabanına kayıt yapılmadı.");
    return;
  }

  if (!changes.length) {
    console.log("Değişiklik yok.");
    return;
  }

  await prisma.$transaction(
    changes.flatMap((change) => [
      prisma.userModule.deleteMany({
        where: { userId: change.userId, moduleId: { notIn: change.desiredIds } },
      }),
      prisma.userModule.createMany({
        data: change.desiredIds.map((moduleId) => ({
          userId: change.userId,
          moduleId,
        })),
        skipDuplicates: true,
      }),
    ]),
  );

  console.log(`Tamamlandı: ${changes.length} kişinin modülleri güncellendi.`);
}

main()
  .catch((error: unknown) => {
    console.error(
      "Modül ataması başarısız:",
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
