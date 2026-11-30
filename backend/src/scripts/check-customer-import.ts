/**
 * Cari Aktarımı önizlemesini bağımsız kontrol: eşleştirme kurallarını KULLANMAZ.
 * Excel'deki her satırın vergi no / TC'sini veritabanında doğrudan arar ve
 * Excel'in yanına "cari-kontrol.csv" yazar. Veritabanına bir şey yazmaz.
 *
 *   npx tsx src/scripts/check-customer-import.ts "C:\Users\USER\Desktop\dosya.xlsx"
 *
 * Beklenen: veritabanında bulunan satırlar = sayfadaki "Güncellenecek" + "Zaten kayıtlı"
 * firmaların satırları; bulunmayanlar = "Yeni firma".
 */
import "dotenv/config";

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../generated/prisma/client.js";
import { readCustomerWorkbook } from "../services/customer-import.service.js";
import { normalizeSearch } from "../utils/customer-search.js";

const digits = (value: string | null) => (value ?? "").replace(/\D/g, "");
const csv = (s: string | number | null | undefined) => `"${String(s ?? "").replace(/"/g, '""')}"`;

async function main() {
  const filePath = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  if (!filePath) throw new Error('Excel dosyasının yolunu verin: npx tsx src/scripts/check-customer-import.ts "C:\\...\\dosya.xlsx"');

  const sheet = await readCustomerWorkbook(filePath);
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL tanımlı değil (.env dosyasını kontrol edin).");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

  try {
    const lines = [
      "Excel satırı;Birim (Firma Adı);Ünvan (Excel);Vergi No;Veritabanında;Kayıtlı firma;Kayıtlı birimler;Bu birim kayıtlı mı;Aktif mi",
    ];
    let found = 0;
    let notFound = 0;
    let unitMissing = 0;

    for (const r of sheet.rows) {
      const number = digits(r.taxNumber) || digits(r.tcNo);
      const firms = number
        ? await prisma.customer.findMany({
            where: {
              source: "CARI",
              mergedIntoId: null,
              OR: [{ taxNumber: number }, { tcNo: number }],
            },
            select: { name: true, units: true, isActive: true },
          })
        : [];

      if (firms.length === 0) {
        notFound++;
        lines.push([r.row, r.name, r.title, number ? (number.length === 11 ? "TC" : number) : "(yok)", "YOK", "", "", "", ""].map(csv).join(";"));
        continue;
      }
      found++;
      for (const f of firms) {
        const hasUnit = f.units.some((u) => normalizeSearch(u) === normalizeSearch(r.name ?? ""));
        if (!hasUnit) unitMissing++;
        lines.push(
          [r.row, r.name, r.title, number.length === 11 ? "TC" : number, firms.length > 1 ? `VAR (${firms.length} firma)` : "VAR",
            f.name, f.units.join(", "), hasUnit ? "evet" : "HAYIR (eklenecek)", f.isActive ? "evet" : "PASİF"]
            .map(csv)
            .join(";"),
        );
      }
    }

    const out = join(dirname(filePath), "cari-kontrol.csv");
    writeFileSync(out, "\uFEFF" + lines.join("\r\n"), "utf8");

    console.log(`Excel satırı (ünvanı dolu): ${sheet.rows.length}`);
    console.log(`Vergi no / TC veritabanında VAR:  ${found} satır`);
    console.log(`  bunlardan birimi henüz kayıtlı olmayan: ${unitMissing}`);
    console.log(`Veritabanında YOK (yeni firma olmalı): ${notFound} satır`);
    console.log(`Rapor: ${out}`);
    console.log("Veritabanına bir şey yazılmadı.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("Kontrol başarısız:", error instanceof Error ? error.message : error);
  process.exit(1);
});
