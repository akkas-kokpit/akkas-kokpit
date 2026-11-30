/**
 * Cari kart listesini (Excel) terminalden aktarır. "Cari Aktarımı" sayfasıyla aynı
 * kuralları kullanır: services/customer-import.service.ts
 *
 * Kullanım (backend klasöründe):
 *   npm run import:customers -- "C:\Users\USER\Desktop\FİRMALAR.xlsx" --dry   (sadece kontrol, yazmaz)
 *   npm run import:customers -- "C:\Users\USER\Desktop\FİRMALAR.xlsx"         (yükler)
 *
 * Sadece ekler ve günceller: yeni firmalar eklenir, mevcut firmaya yeni birim eklenir,
 * boş bilgiler doldurulur. Excel'de olmayan firmalara dokunulmaz.
 *
 *   --deactivate-missing  Liste carilerin TAMAMIYSA: listede olmayan cari firmaları
 *                         pasif yapar (silinmez). Yalnızca yeni carileri içeren
 *                         listede KULLANMAYIN, bütün eski firmalar pasife düşer.
 *
 * Yükleme, sayfadaki "Geçmiş" listesine de yazılır (yükleyen: Terminal).
 *
 * Her çalıştırmada Excel'in yanına "birlestirme-raporu.csv" yazılır: dosya içinde
 * hangi satırlar tek firmaya birleştirildi, hangileri elle kontrol edilmeli.
 */
import "dotenv/config";

import { writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../generated/prisma/client.js";
import {
  applyCustomerImport,
  buildImportPreview,
  planCustomerImport,
  readCustomerWorkbook,
} from "../services/customer-import.service.js";
import {
  dedupeCustomers,
  MATCH_REASONS,
  matchReason,
  type CustomerRow,
  type DedupeGroup,
  type MatchReason,
} from "../utils/customer-dedupe.js";

const digits = (value: string | null) => (value ?? "").replace(/\D/g, "");
const isTcLike = (value: string | null) => digits(value).length === 11;
const csv = (s: string | null | undefined) => `"${(s ?? "").replace(/"/g, '""')}"`;

/**
 * Birleştirme raporu. En riskli gruplar en üstte:
 * önce "KONTROL" (aynı numarada farklı firmalar), sonra gerekçesi en zayıf birleştirmeler.
 */
function writeReport(filePath: string, groups: DedupeGroup[]) {
  const out = join(dirname(filePath), "birlestirme-raporu.csv");
  const lines = ["Grup;Risk;Durum;Gerekçe;Excel satırı;Birim (Firma Adı);Ünvan;Adres 1;İlçe;Şehir;Vergi No"];
  const line = (group: number, risk: string, status: string, reason: string, r: CustomerRow) =>
    [String(group), risk, status, reason, String(r.row), r.name, r.title, r.address1, r.district, r.city,
      isTcLike(r.taxNumber) ? "(TC)" : r.taxNumber]
      .map(csv)
      .join(";");

  const rank = (reason: MatchReason) =>
    ({ "Dolaylı benzerlik (zincir)": 4, "Yalnız ilk kelime aynı": 3, "Ünvan benzer": 2, "Numarasız: ünvan + şehir aynı": 1, "Ünvan aynı, yazım farkı": 0 })[reason];
  const RISK = ["3-Düşük", "2-Orta", "2-Orta", "1-Yüksek", "1-Yüksek"];

  const rows = groups
    .filter((g) => g.merged.length || g.needsReview)
    .map((g) => {
      const reasons = g.merged.map((m) => matchReason(g.kept, m));
      const worst = reasons.length ? Math.max(...reasons.map(rank)) : 0;
      return { g, reasons, score: (g.needsReview ? 10 : 0) + worst, worst };
    })
    .sort((a, b) => b.score - a.score);

  let n = 0;
  for (const { g, reasons, worst } of rows) {
    n++;
    const risk = g.needsReview ? "0-KONTROL" : RISK[worst];
    const status = g.needsReview ? "TUTULDU (aynı numarada başka firma da var)" : "TUTULDU";
    lines.push(line(n, risk, status, "", g.kept));
    g.merged.forEach((m, i) => lines.push(line(n, risk, "BİRLEŞTİRİLDİ (eklenmeyecek)", reasons[i], m)));
  }
  // BOM: Excel Türkçe karakterleri doğru açsın
  writeFileSync(out, "\uFEFF" + lines.join("\r\n"), "utf8");

  const counts = new Map<MatchReason, number>(MATCH_REASONS.map((r) => [r, 0]));
  for (const { reasons } of rows) for (const r of reasons) counts.set(r, (counts.get(r) ?? 0) + 1);
  return { out, counts };
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry");
  const deactivateMissing = args.includes("--deactivate-missing");
  if (args.includes("--replace")) {
    throw new Error("--replace kaldırıldı: firmalara bağlı ziyaret, Check-Up ve teklifler var, cari firmalar silinemez.");
  }
  const filePath = args.find((arg) => !arg.startsWith("--"));
  if (!filePath) {
    console.error('Excel dosyasının yolunu verin: npm run import:customers -- "C:\\...\\FİRMALAR.xlsx"');
    process.exit(1);
  }

  const sheet = await readCustomerWorkbook(filePath);
  const report = writeReport(filePath, dedupeCustomers(sheet.rows));

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL tanımlı değil (.env dosyasını kontrol edin).");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

  try {
    const preview = buildImportPreview(sheet, await planCustomerImport(prisma, sheet.rows));
    const c = preview.counts;
    console.log(`Sayfa: ${preview.sheetName}`);
    console.log(`Excel'deki satır: ${c.excelRows} (ünvanı boş, atlanan: ${c.skippedNoTitle}; boş satır: ${c.emptyRows})`);
    console.log("Birimler (\"Firma Adı\" sütunu):");
    for (const u of preview.units) console.log(`  ${u.name.padEnd(30)} ${String(u.rowCount).padStart(6)}${u.isNew ? "  << ilk kez görülüyor" : ""}`);
    console.log(`Dosya içinde aynı firmaya birleşen satır: ${c.inFileMergedRows}`);
    console.log(`Yeni firma:                         ${c.newFirms}`);
    console.log(`Güncellenecek mevcut firma:         ${c.updatedFirms} (yeni birim eklenen: ${c.addedUnits})`);
    console.log(`Zaten kayıtlı, değişiklik yok:      ${c.unchanged}`);
    console.log(`Kontrol edilmeli:                   ${c.review}`);
    console.log(`Cariye birleşecek kullanıcı firması: ${c.userMerges}`);
    console.log("Dosya içi birleştirme gerekçeleri (satır sayısı):");
    for (const [reason, count] of report.counts) console.log(`  ${reason.padEnd(30)} ${count}`);
    console.log(`Rapor: ${report.out}`);

    if (dryRun) {
      console.log("--dry: veritabanına bir şey yazılmadı.");
      return;
    }

    const { plan, result } = await applyCustomerImport(prisma, sheet, {
      fileName: basename(filePath),
      userId: null,
    });
    console.log(
      `Bitti. Yeni: ${result.created}, güncellenen: ${result.updated} (yeni birim: ${result.addedUnits}, ` +
        `yeniden aktif: ${result.reactivated}), değişmeyen: ${result.unchanged}, ` +
        `cari kaydına birleştirilen kullanıcı firması: ${result.mergedUserFirms}`,
    );

    if (deactivateMissing) {
      const touchedIds = [...plan.updates.map((u) => u.target.id), ...plan.unchanged.map((u) => u.target.id)];
      const createdKeys = plan.creates.map((x) => x.group.key);
      const stale = await prisma.customer.updateMany({
        where: {
          source: "CARI",
          isActive: true,
          mergedIntoId: null,
          id: { notIn: touchedIds },
          OR: [{ importKey: null }, { importKey: { notIn: createdKeys } }],
        },
        data: { isActive: false },
      });
      console.log(`--deactivate-missing: listede olmadığı için pasif yapılan: ${stale.count}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("\nAktarım başarısız:", error instanceof Error ? error.message : error);
  process.exit(1);
});
