/**
 * Cari kart listesini (Excel) Customer tablosuna aktarır.
 *
 * Kullanım (backend klasöründe):
 *   npm run import:customers -- "C:\Users\USER\Desktop\FİRMALAR.xlsx" --dry   (sadece kontrol, yazmaz)
 *   npm run import:customers -- "C:\Users\USER\Desktop\FİRMALAR.xlsx"         (yükler)
 *
 * Firma = "Ünvan" sütunu. "Firma Adı" sütunu carinin bizdeki birimidir (AKER, OSGB…)
 * ve "units" alanına yazılır; aynı firma birden fazla birimde varsa tek kayıt olur.
 *
 * Yinelenen firmalar birleştirilir (kurallar: src/utils/customer-dedupe.ts).
 *
 *   --replace  Yüklemeden önce tablodaki bütün firmaları siler (ilk kurulum / düzeltme).
 * Her çalıştırmada Excel'in yanına "birlestirme-raporu.csv" yazılır: hangi satır
 * tutuldu, hangileri ona birleştirildi, hangileri elle kontrol edilmeli.
 *
 * Aynı dosya tekrar yüklenirse kayıtlar çoğalmaz. Listeden çıkan firmalar silinmez,
 * pasif yapılır ve öneride görünmez.
 *
 * Yalnızca cari (CARI) firmalara dokunur. Kullanıcıların eklediği firmalar (USER)
 * ve firma kişileri olduğu gibi kalır. Aktarımdan sonra cariye girmiş kullanıcı
 * firmaları (aynı vergi no ya da birebir aynı ünvan) cari kaydına birleştirilir.
 */
import "dotenv/config";

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { PrismaPg } from "@prisma/adapter-pg";
import ExcelJS from "exceljs";

import { PrismaClient } from "../generated/prisma/client.js";
import { mergeUserFirmsIntoCari } from "../services/customer-registry.js";
import {
  dedupeCustomers,
  MATCH_REASONS,
  matchReason,
  type CustomerRow,
  type DedupeGroup,
  type MatchReason,
} from "../utils/customer-dedupe.js";
import { buildCustomerSearchText, normalizeSearch } from "../utils/customer-search.js";

const BATCH_SIZE = 500;

/** Excel başlığı -> alan. Başlıklar sadeleştirilerek karşılaştırılır. */
const HEADERS = {
  "firma adi": "name",
  unvan: "title",
  "adres 1": "address1",
  "adres 2": "address2",
  ilce: "district",
  sehir: "city",
  "vergi dairesi": "taxOffice",
  "vergi numarasi": "taxNumber",
  "tc kimlik no": "tcNo",
} as const;

type Field = (typeof HEADERS)[keyof typeof HEADERS];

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
  const replace = args.includes("--replace");
  const filePath = args.find((arg) => !arg.startsWith("--"));

  if (!filePath) {
    console.error('Excel dosyasının yolunu verin: npm run import:customers -- "C:\\...\\FİRMALAR.xlsx"');
    process.exit(1);
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const sheet =
    workbook.worksheets.find((ws) => normalizeSearch(ws.name).startsWith("carikartlistesi")) ??
    workbook.worksheets[0];
  if (!sheet) throw new Error("Excel dosyasında sayfa bulunamadı.");

  // Başlık satırı: sütun numarası -> alan
  const columns = new Map<number, Field>();
  sheet.getRow(1).eachCell((cell, col) => {
    const field = HEADERS[normalizeSearch(cell.text) as keyof typeof HEADERS];
    if (field) columns.set(col, field);
  });
  const found = new Set(columns.values());
  if (!found.has("name") && !found.has("title")) {
    throw new Error(`"${sheet.name}" sayfasında "Firma Adı" / "Ünvan" başlıkları bulunamadı.`);
  }
  const missing = Object.entries(HEADERS).filter(([, f]) => !found.has(f)).map(([h]) => h);
  if (missing.length) console.warn(`Uyarı: şu sütunlar bulunamadı, boş geçilecek: ${missing.join(", ")}`);

  const rows: CustomerRow[] = [];
  let emptyRows = 0;
  let noTitle = 0;

  sheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
    if (rowNumber === 1) return;
    const row: CustomerRow = {
      row: rowNumber, name: null, title: null, address1: null, address2: null,
      district: null, city: null, taxOffice: null, taxNumber: null, tcNo: null,
    };
    for (const [col, field] of columns) {
      const text = excelRow.getCell(col).text.replace(/\s+/g, " ").trim();
      row[field] = text || null;
    }
    const { row: _r, ...values } = row;
    if (Object.values(values).every((v) => !v)) {
      emptyRows++;
      return;
    }
    // Ünvan yoksa firma belli değil ("Firma Adı" yalnızca birim)
    if (!row.title) {
      noTitle++;
      return;
    }
    row.taxNumber = digits(row.taxNumber) || row.taxNumber;
    row.tcNo = digits(row.tcNo) || null;
    rows.push(row);
  });

  const groups = dedupeCustomers(rows);
  const mergedRows = groups.reduce((n, g) => n + g.merged.length, 0);
  const mergedGroups = groups.filter((g) => g.merged.length).length;
  const reviewNumbers = new Set(groups.filter((g) => g.needsReview).map((g) => g.key)).size;
  const report = writeReport(filePath, groups);

  console.log(`Sayfa: ${sheet.name}`);
  console.log(`Excel'deki firma satırı: ${rows.length} (atlanan: ${noTitle} ünvanı boş, ${emptyRows} boş satır)`);
  const unitCounts = new Map<string, number>();
  for (const r of rows) unitCounts.set(r.name ?? "(boş)", (unitCounts.get(r.name ?? "(boş)") ?? 0) + 1);
  console.log(`"Firma Adı" sütunundaki birimler (${unitCounts.size} farklı değer, en çok 15):`);
  for (const [unit, count] of [...unitCounts].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
    console.log(`  ${unit.padEnd(30)} ${count}`);
  }
  console.log(`Birleştirilen: ${mergedRows} satır, ${mergedGroups} firmaya katıldı`);
  console.log(`Aynı numarada farklı ünvan, ayrı tutulan (kontrol edilmeli): ${reviewNumbers} kayıt`);
  console.log(`Yüklenecek firma: ${groups.length}`);
  console.log("Birleştirme gerekçeleri (satır sayısı):");
  for (const [reason, count] of report.counts) console.log(`  ${reason.padEnd(30)} ${count}`);
  console.log(`Rapor: ${report.out}  (en riskli gruplar en üstte)`);

  if (dryRun) {
    console.log("--dry: veritabanına bir şey yazılmadı.");
    return;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL tanımlı değil (.env dosyasını kontrol edin).");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

  try {
    if (replace) {
      // Kullanıcıların eklediği firmalar silinmez
      const removed = await prisma.customer.deleteMany({ where: { source: "CARI" } });
      console.log(`--replace: tablodaki ${removed.count} eski cari kaydı silindi.`);
    }
    const before = await prisma.customer.count({ where: { source: "CARI" } });
    const startedAt = new Date();
    for (let i = 0; i < groups.length; i += BATCH_SIZE) {
      const batch = groups.slice(i, i + BATCH_SIZE);
      await prisma.$transaction(
        batch.map(({ key: importKey, kept: r, merged }) => {
          const units = [...new Set([r, ...merged].map((x) => x.name).filter((x): x is string => !!x))].sort();
          const data = {
            source: "CARI" as const,
            name: r.title!,
            title: null,
            units,
            address1: r.address1,
            address2: r.address2,
            district: r.district,
            city: r.city,
            taxOffice: r.taxOffice,
            taxNumber: r.taxNumber,
            tcNo: r.tcNo,
            searchText: buildCustomerSearchText([
              r.title,
              // 11 hane = TC: aramaya katma
              isTcLike(r.taxNumber) ? null : r.taxNumber,
              r.district,
              r.city,
            ]),
            isActive: true,
          };
          return prisma.customer.upsert({
            where: { importKey },
            create: { importKey, ...data },
            update: data,
          });
        }),
      );
      process.stdout.write(`\rYazıldı: ${Math.min(i + BATCH_SIZE, groups.length)} / ${groups.length}`);
    }
    const after = await prisma.customer.count({ where: { source: "CARI" } });
    // Bu yüklemede gelmeyen eski cari kayıtları: silme, pasif yap
    const stale = await prisma.customer.updateMany({
      where: { source: "CARI", updatedAt: { lt: startedAt }, isActive: true },
      data: { isActive: false },
    });
    // Cariye girmiş kullanıcı firmaları: cari kaydına birleştir
    const mergedUserFirms = await mergeUserFirmsIntoCari(prisma);
    console.log(
      `\nBitti. Yeni eklenen: ${after - before}, güncellenen: ${groups.length - (after - before)}, ` +
        `listede olmadığı için pasif yapılan: ${stale.count}, aktif firma: ${groups.length}, ` +
        `cari kaydına birleştirilen kullanıcı firması: ${mergedUserFirms}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("\nAktarım başarısız:", error instanceof Error ? error.message : error);
  process.exit(1);
});
