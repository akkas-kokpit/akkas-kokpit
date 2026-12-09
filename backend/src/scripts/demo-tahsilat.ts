/**
 * Tahsilat Yönetimi: TEST ortamı için örnek (demo) veri.
 *
 *   Yükle:  npm run demo:tahsilat -- yukle
 *   Sil:    npm run demo:tahsilat -- sil
 *   Sunucuda (test): docker exec akkas-kokpit-dev-backend node dist/scripts/demo-tahsilat.js yukle
 *
 * Bütün senaryolar için ~45 örnek firma ("DEMO" ile başlar, vergi no 99000000xx):
 * dört aylık bakiye yüklemesi (Eylül–Aralık), 12 aylık tahsilat listesi, WhatsApp
 * mesajları ve cevapları, hatırlatmalar, firma ayarları, arama sonuçları.
 *
 * Güvenlik:
 * - Veritabanı adında "prod" geçiyorsa çalışmaz (canlıda kullanılamaz).
 * - Yalnız DEMO yüklemelerine ve DEMO firmalarına yazar; gerçek firmalara dokunmaz.
 *   Excel'den çıkarım (hatırlatma kapandı) çalıştırılmaz.
 * - "sil" yalnız DEMO kayıtlarını siler; gerçek son yükleme yeniden ekranda görünür.
 * - Demo yüklüyken ekranda son yükleme DEMO yüklemesidir; gerçek firmalar görünmez.
 */
import ExcelJS from "exceljs";

import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import {
  addReminder,
  firmRefOf,
  recordCallOutcome,
  resolveMissing,
  updateFirm,
  updateFirmMobile,
} from "../services/receivable-collection.service.js";
import {
  buildReceivablePreview,
  matchReceivables,
  readReceivableWorkbook,
} from "../services/receivable-import.service.js";
import { applyMovementImport, readMovementWorkbook } from "../services/receivable-payment.service.js";

const DEMO = "DEMO";
const TAX = (n: number) => `99000000${String(n).padStart(2, "0")}`;

/* ---------- Tarihler ---------- */

const today = todayInIstanbul(); // "2026-12-03"
const [ty, tm] = today.split("-").map(Number);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const monthStart = (back: number) => new Date(Date.UTC(ty, tm - 1 - back, 1));
const monthEnd = (back: number) => new Date(Date.UTC(ty, tm - back, 0));
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return ymd(d);
};

/* ---------- Firmalar ----------
 * pattern: son 12 tam ay (en eskiden geçen aya), p = ödedi, u = ödemedi, - = fatura yok
 * monthly: aylık fatura; balance: bugünkü bakiye (grup şirketi başına)
 */
type Demo = {
  n: number;
  title: string;
  units: { unit: string | null; balance: number }[];
  mobile: boolean;
  pattern: string;
  monthly: number;
  /** Tahsilat listesinde yok: takvim bakiye değişiminden tahmin edilir */
  noMovements?: boolean;
  /** Yalnız bugünkü yüklemede var (yeni firma) */
  onlyNow?: boolean;
  /** Bugünkü dosyada yok: eski bakiyesiyle "son yüklemede yok" */
  onlyPast?: boolean;
  /** Bu firmanın cep numarası şu firmayla aynı (ortak numara: mali müşavir vb.) */
  sharesPhoneWith?: number;
  /** Bu ay ödenen tutar (yalnız bugünkü bakiyeden düşer): "ödeme geldi" */
  paidNow?: number;
  scenario: string;
};

const P12 = "pppppppppppp";
const firms: Demo[] = [
  { n: 1, title: "DEMO Mavi Lojistik A.Ş.", units: [{ unit: "OSGB", balance: 9_000 }], mobile: true, pattern: "ppppppppppuu", monthly: 4_500, scenario: "Mesaj gidecek: 5.000 TL üzeri, son 2 ay ödemedi" },
  { n: 2, title: "DEMO Yıldız Gıda Ltd. Şti.", units: [{ unit: "DANIŞMANLIK", balance: 6_000 }], mobile: true, pattern: P12, monthly: 6_000, scenario: "Mesaj gönderme: düzenli ödüyor" },
  { n: 3, title: "DEMO Kaya İnşaat A.Ş.", units: [{ unit: "OSGB", balance: 28_000 }], mobile: true, pattern: "ppppppppuuuu", monthly: 7_000, scenario: "Sadece aransın + yüksek risk (4 ay)" },
  { n: 4, title: "DEMO Ege Tekstil Ltd. Şti.", units: [{ unit: "OSGB", balance: 15_600 }], mobile: true, pattern: "pppppppppuuu", monthly: 5_200, scenario: "Aranmalı: 3 mesaja cevap yok" },
  { n: 5, title: "DEMO Akdeniz Otomotiv A.Ş.", units: [{ unit: "TEKNOLOJİ", balance: 11_400 }], mobile: true, pattern: "ppppppppppuu", monthly: 5_700, scenario: "Cevap: Ödeme yaptım" },
  { n: 6, title: "DEMO Güney Medikal Ltd. Şti.", units: [{ unit: "OSGB", balance: 18_900 }], mobile: true, pattern: "pppppppppuuu", monthly: 6_300, scenario: "Cevap: Beni arayın" },
  { n: 7, title: "DEMO Kuzey Enerji A.Ş.", units: [{ unit: "PATENT", balance: 7_800 }], mobile: true, pattern: "ppppppppppuu", monthly: 3_900, scenario: "Cevap: Ekstre istiyorum" },
  { n: 8, title: "DEMO Doğa Ambalaj Ltd. Şti.", units: [{ unit: "DANIŞMANLIK", balance: 9_600 }], mobile: true, pattern: "ppppppppppuu", monthly: 4_800, scenario: "Cevap (yazı): Hafta sonu ödeyeceğiz" },
  { n: 9, title: "DEMO Bora Makina A.Ş.", units: [{ unit: "OSGB", balance: 22_000 }], mobile: true, pattern: "pppppppppuuu", monthly: 5_500, scenario: "Cevap yanıtlandı + 10 gün sonra hatırlatma" },
  { n: 10, title: "DEMO Çınar Kimya Ltd. Şti.", units: [{ unit: "AKER", balance: 8_400 }], mobile: true, pattern: "ppppppppppuu", monthly: 4_200, scenario: "Bugün hatırlatılacak (müşteri bugünü istedi)" },
  { n: 11, title: "DEMO Atlas Gıda A.Ş.", units: [{ unit: "OSGB", balance: 6_200 }], mobile: true, pattern: "pppppppppppu", monthly: 6_200, scenario: "Her ay 15'inde hatırlatma" },
  { n: 12, title: "DEMO Selin Turizm Ltd. Şti.", units: [{ unit: "TEKNOLOJİ", balance: 14_700 }], mobile: true, pattern: "pppppppppuuu", monthly: 4_900, scenario: "Kokpit'ten numara güncellendi" },
  { n: 13, title: "DEMO Nehir Plastik A.Ş.", units: [{ unit: "OSGB", balance: 10_800 }], mobile: true, pattern: "ppppppppppuu", monthly: 5_400, scenario: "Gönderildi: 5 gün önce, okundu" },
  { n: 14, title: "DEMO Toprak Tarım Ltd. Şti.", units: [{ unit: "AKER", balance: 12_300 }], mobile: true, pattern: "pppppppppuuu", monthly: 4_100, scenario: "İletilemedi: numara hatalı" },
  { n: 15, title: "DEMO Zirve Elektrik Ltd. Şti.", units: [{ unit: "DANIŞMANLIK", balance: 12_000 }], mobile: false, pattern: "pppppppppuuu", monthly: 4_000, scenario: "Numara yok" },
  { n: 16, title: "DEMO Lale Kozmetik Ltd. Şti.", units: [{ unit: "PATENT", balance: 3_600 }], mobile: true, pattern: "pppppppppuuu", monthly: 1_200, scenario: "3 aylık fatura birikti (tutar 5.000 altı)" },
  { n: 17, title: "DEMO Martı Yayıncılık Ltd. Şti.", units: [{ unit: "OSGB", balance: 2_000 }], mobile: true, pattern: "pppppppppppu", monthly: 2_000, scenario: "Kurala uymuyor (küçük borç)" },
  { n: 18, title: "DEMO Defne Mimarlık Ltd. Şti.", units: [{ unit: "AKER", balance: -1_500 }], mobile: true, pattern: P12, monthly: 3_000, scenario: "Alacaklı (borcu yok)" },
  { n: 19, title: "DEMO Pınar Kuyumculuk Ltd. Şti.", units: [{ unit: "OSGB", balance: 9_000 }, { unit: "AKER", balance: 3_000 }], mobile: true, pattern: "ppppppppppuu", monthly: 6_000, scenario: "İki grup şirketinde borç (OSGB + AKER)" },
  { n: 20, title: "DEMO Ufuk Bilişim A.Ş.", units: [{ unit: null, balance: 7_500 }], mobile: true, pattern: "ppppppppppuu", monthly: 3_750, scenario: "Grup şirketi belirtilmemiş" },
  { n: 21, title: "DEMO Anka Lojistik Ltd. Şti.", units: [{ unit: "OSGB", balance: 16_500 }], mobile: true, pattern: "pppppppppuuu", monthly: 5_500, scenario: "Bugün arandı: ulaşılamadı (yarın tekrar)" },
  { n: 22, title: "DEMO Ekin Sağlık Ltd. Şti.", units: [{ unit: "DANIŞMANLIK", balance: 13_200 }], mobile: true, pattern: "ppppppppppuu", monthly: 6_600, scenario: "Bugün arandı: ödedim dedi" },
  { n: 23, title: "DEMO Yeni Başlangıç Ltd. Şti.", units: [{ unit: "TEKNOLOJİ", balance: 6_500 }], mobile: true, pattern: "------------", monthly: 6_500, onlyNow: true, noMovements: true, scenario: "Yeni firma: bilgi az" },
  { n: 24, title: "DEMO Dalgıç Denizcilik A.Ş.", units: [{ unit: "OSGB", balance: 8_000 }], mobile: true, pattern: "ppppppppppup", monthly: 4_000, noMovements: true, scenario: "Tahsilat listesi yok: takvim tahmini (kesikli)" },
  { n: 25, title: "DEMO Sarp Madencilik A.Ş.", units: [{ unit: "AKER", balance: 64_000 }], mobile: true, pattern: "ppppuuuuuuuu", monthly: 8_000, scenario: "Yüksek risk: 8 aydır ödemiyor" },
  { n: 26, title: "DEMO Irmak Tekstil Ltd. Şti.", units: [{ unit: "PATENT", balance: 10_500 }], mobile: true, pattern: "pupupuppupup", monthly: 3_500, scenario: "Takip: düzensiz ödüyor" },
  { n: 27, title: "DEMO Kartal Güvenlik A.Ş.", units: [{ unit: "OSGB", balance: 12_000 }], mobile: true, pattern: "ppppppppppuu", monthly: 6_000, onlyPast: true, scenario: "Son yüklemede yok: kontrol et (mesaj gitmez)" },
  { n: 28, title: "DEMO Lodos Enerji Ltd. Şti.", units: [{ unit: "DANIŞMANLIK", balance: 9_000 }], mobile: true, pattern: "pppppppppuuu", monthly: 3_000, onlyPast: true, scenario: "Son yüklemede yok, borç devam ediyor onaylandı" },
  { n: 29, title: "DEMO Poyraz Makine A.Ş.", units: [{ unit: "OSGB", balance: 14_000 }], mobile: true, pattern: "------------", monthly: 14_000, onlyNow: true, noMovements: true, scenario: "Yeni gelen firma (Yeni etiketi)" },
  { n: 32, title: "DEMO Akdeniz Yedek Parça Ltd. Şti.", units: [{ unit: "OSGB", balance: 9_000 }], mobile: true, pattern: "pppppppppuuu", monthly: 2_250, sharesPhoneWith: 5, scenario: "Ortak numara: Akdeniz Otomotiv'in numarası; onun cevabı bunu da \"Cevap verdi\" yapar" },
  { n: 31, title: "DEMO Kuzgun Kimya Ltd. Şti.", units: [{ unit: "OSGB", balance: 8_000 }, { unit: "AKER", balance: -9_000 }], mobile: true, pattern: "pppppppppuuu", monthly: 2_000, scenario: "Şirketler ayrı: OSGB 8.000 borç, AKER 9.000 alacak → yalnız OSGB mesajı" },
  { n: 30, title: "DEMO Rota Kargo A.Ş.", units: [{ unit: "OSGB", balance: 5_000 }], mobile: true, pattern: "ppppppppppuu", monthly: 5_000, paidNow: 10_000, scenario: "Ödeme geldi: bakiye 10.000 düştü" },
];
/** Bu grup şirketinin bakiyesi bugün yüklenmedi: 12 gün önceki dosyadan (eski bakiye uyarısı) */
const STALE_UNIT = "AKER";
const STALE_DAYS_AGO = 16;

// Dolgu: listeler dolu görünsün
const FILL_NAMES = [
  "Akasya Mobilya", "Bulut Yazılım", "Ceylan Matbaa", "Deniz Ürünleri", "Elif Tekstil", "Fırat Yapı", "Gökkuşağı Boya",
  "Hilal Gıda", "İnci Kozmetik", "Jale Tasarım", "Kartal Nakliyat", "Lider Metal", "Mercan Turizm", "Nar Organik",
  "Orkide Çiçekçilik", "Papatya Kreş", "Rüzgar Enerji", "Sedir Orman", "Tuna Balıkçılık", "Umut Eğitim",
];
const UNITS = ["OSGB", "AKER", "DANIŞMANLIK", "TEKNOLOJİ", "PATENT", "NURALAİ"];
const FILL_PATTERNS = [P12, "ppppppppppup", "pppppppppppu", "ppppppppuupp", P12, "pppppupppppp", "pppppppppuuu"];
FILL_NAMES.forEach((name, i) => {
  const monthly = 1_500 + ((i * 1_370) % 6_000);
  const pattern = FILL_PATTERNS[i % FILL_PATTERNS.length];
  const unpaidTail = pattern.length - pattern.replace(/u+$/, "").length;
  firms.push({
    n: 40 + i,
    title: `DEMO ${name} ${i % 2 ? "A.Ş." : "Ltd. Şti."}`,
    units: [{ unit: UNITS[i % UNITS.length], balance: monthly * Math.max(1, unpaidTail) }],
    mobile: i % 5 !== 3,
    pattern,
    monthly,
    paidNow: i % 4 === 1 ? monthly : undefined,
    scenario: "Dolgu",
  });
});

/* ---------- Bakiye geçmişi ----------
 * 12 ay önce bakiye 0 kabul edilir; her ay ayın 3'ünde fatura kesilir (monthly),
 * "p" olan ay ayın 20'sinde ödenir. Bugün (ayın 3'ü ve sonrası) bu ayın faturası da kesilmiştir.
 * Ay sonu bakiyesi = monthly × (o aya kadar ödenmeyen ay sayısı). Birden çok grup
 * şirketinde borç varsa toplam, units'teki oranlarla bölünür. Defne: sabit alacak.
 */
function balanceAt(f: Demo, unitIndex: number, monthsBack: number): number {
  if (f.n === 18) return -1_500;
  // Alacaklı olunan grup şirketi: sabit alacak (borçtan düşülmez)
  if (f.units[unitIndex].balance < 0) return f.units[unitIndex].balance;
  // Eski kalan grup şirketi: bugünkü dosya yerine geçen ayın bakiyesi
  if (monthsBack === 0 && f.units[unitIndex].unit === STALE_UNIT) return balanceAt(f, unitIndex, 1);
  const months = monthsBack === 0 ? 12 : 13 - monthsBack;
  const unpaid = [...f.pattern.slice(0, months)].filter((c) => c === "u").length;
  const total = Math.max(0, f.monthly * (unpaid + (monthsBack === 0 ? 1 : 0)) - (monthsBack === 0 ? (f.paidNow ?? 0) : 0));
  const weights = f.units.map((u) => Math.max(u.balance, 0));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return Math.round(((total * weights[unitIndex]) / sum) * 100) / 100;
}

/** Demo cep numarası; 14 hatalı numara (iletilemedi) */
const demoPhone = (n: number) =>
  n === 14 ? "0599 999 99 99" : `0599 000 ${String(n).padStart(2, "0")} ${String(n * 3).padStart(2, "0").slice(-2)}`;

/* ---------- Excel ---------- */

async function balanceSheet(monthsBack: number) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Bakiye");
  ws.addRow(["Ünvan", "Grup Şirketi", "Vergi No", "Cep Telefonu", "Bakiye"]);
  for (const f of firms) {
    if (f.onlyNow && monthsBack > 0) continue;
    if (f.onlyPast && monthsBack === 0) continue;
    for (const [ui, u] of f.units.entries()) {
      ws.addRow([
        f.title,
        u.unit ?? "",
        TAX(f.n),
        f.mobile ? demoPhone(f.sharesPhoneWith ?? f.n) : "",
        balanceAt(f, ui, monthsBack),
      ]);
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function movementSheet() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Cari Hareket");
  ws.addRow(["Ünvan", "Grup Şirketi", "Vergi No", "Tarih", "Fiş Türü", "Borç", "Alacak"]);
  for (const f of firms) {
    if (f.noMovements) continue;
    const unit = f.units.find((u) => u.balance > 0)?.unit ?? f.units[0].unit ?? "";
    for (let i = 0; i < 12; i++) {
      const back = 12 - i; // 12 ay önce … geçen ay
      const c = f.pattern[i];
      if (c === "-") continue;
      const start = monthStart(back);
      ws.addRow([f.title, unit, TAX(f.n), new Date(start.getTime() + 2 * 86_400_000), "Satış Faturası", f.monthly, 0]);
      if (c === "p") ws.addRow([f.title, unit, TAX(f.n), new Date(start.getTime() + 19 * 86_400_000), "Banka Havalesi", 0, f.monthly]);
    }
  }
  ws.getColumn(4).numFmt = "dd.mm.yyyy";
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ---------- Yükleme (Excel'den çıkarım olmadan) ---------- */

type Written = { id: number; createdAt: Date; rows: Awaited<ReturnType<typeof matchReceivables>> };

async function writeImport(buffer: Buffer, fileName: string, createdAt: Date, userId: number | null, prev: Written | null) {
  const sheet = await readReceivableWorkbook(buffer);
  const fileRows = await matchReceivables(prisma, sheet.rows);
  // Önceki demo yüklemesinde olup bu dosyada olmayan borçlular: "son yüklemede yok" olarak taşınır
  const fileKeys = new Set(fileRows.map((r) => r.firmKey));
  const carried = (prev?.rows ?? []).filter((r) => !fileKeys.has(r.firmKey) && r.balance > 0);
  const rows = [...fileRows, ...carried];
  const prevBalance = new Map((prev?.rows ?? []).map((r) => [r.firmKey, r.balance]));
  const prevRefs = new Set((prev?.rows ?? []).map((r) => firmRefOf(r.firmKey)));
  const staleAt = new Date(createdAt.getTime() - STALE_DAYS_AGO * 86_400_000);
  const isLatest = Date.now() - createdAt.getTime() < 3_600_000;
  const debtors = rows.filter((r) => r.balance > 0);
  const preview = buildReceivablePreview(sheet, rows, null);
  const imp = await prisma.receivableImport.create({
    data: {
      fileName,
      sheetName: sheet.sheetName,
      excelRows: sheet.excelRows,
      rowCount: rows.length,
      matched: debtors.filter((r) => r.customerId).length,
      debtorCount: debtors.length,
      totalDebt: Math.round(debtors.reduce((s, r) => s + r.balance, 0) * 100) / 100,
      withMobile: debtors.filter((r) => r.mobile).length,
      details: { version: 1, preview } as unknown as Prisma.InputJsonObject,
      createdById: userId,
      createdAt,
    },
  });
  await prisma.receivableBalance.createMany({
    data: rows.map((r) => {
      const missing = !fileKeys.has(r.firmKey);
      const stale = isLatest && !missing && r.unit === STALE_UNIT;
      return {
      missing,
      // Taşınan satır önceki dosyanın tarihini; eski kalan grup şirketi 12 gün önceyi taşır
      seenAt: missing ? prev!.createdAt : stale ? staleAt : createdAt,
      prevBalance: missing ? null : stale ? r.balance : (prevBalance.get(r.firmKey) ?? null),
      isNew: !missing && !!prev && !prevRefs.has(firmRefOf(r.firmKey)),
      importId: imp.id,
      excelRow: r.row,
      customerId: r.customerId,
      firmKey: r.firmKey,
      title: r.title,
      unit: r.unit,
      code: r.code,
      taxNumber: r.taxNumber,
      phoneRaw: r.phoneRaw,
      mobile: r.mobile,
      balance: r.balance,
      overdueAmount: r.overdueAmount,
      dueDate: r.dueDate ? new Date(`${r.dueDate}T00:00:00Z`) : null,
      overdueDays: r.overdueDays,
      };
    }),
  });
  return { id: imp.id, createdAt, rows };
}

/* ---------- Sil ---------- */

async function demoRefs() {
  const rows = await prisma.receivableBalance.findMany({
    where: { import: { fileName: { startsWith: DEMO } } },
    select: { firmKey: true },
    distinct: ["firmKey"],
  });
  return [...new Set(rows.map((r) => firmRefOf(r.firmKey)))];
}

async function remove() {
  const refs = await demoRefs();
  const firmIds = (await prisma.receivableFirm.findMany({ where: { firmRef: { in: refs } }, select: { id: true } })).map(
    (f) => f.id,
  );
  const replies = await prisma.receivableReply.deleteMany({ where: { firmId: { in: firmIds } } });
  const firmsDel = await prisma.receivableFirm.deleteMany({ where: { id: { in: firmIds } } }); // mesaj, hatırlatma, geçmiş: cascade
  const moves = await prisma.receivablePaymentImport.deleteMany({ where: { fileName: { startsWith: DEMO } } });
  const imps = await prisma.receivableImport.deleteMany({ where: { fileName: { startsWith: DEMO } } });
  console.log(
    `Silindi: ${imps.count} bakiye yüklemesi, ${moves.count} tahsilat yüklemesi, ${firmsDel.count} firma kaydı, ${replies.count} cevap.`,
  );
}

/* ---------- Yükle ---------- */

async function load() {
  await remove();
  const user =
    (await prisma.user.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { id: "asc" } })) ??
    (await prisma.user.findFirst({ orderBy: { id: "asc" } }));
  if (!user) throw new Error("Kullanıcı yok.");
  const uid = user.id;

  // 1) Dört bakiye yüklemesi: 3 ay öncesinin sonu … bugün
  let last: Written | null = null;
  for (const back of [3, 2, 1, 0]) {
    const at = back === 0 ? new Date() : new Date(`${ymd(monthEnd(back))}T15:00:00+03:00`);
    const label = back === 0 ? "bugün" : ymd(monthEnd(back));
    last = await writeImport(await balanceSheet(back), `${DEMO} · bakiye ${label}.xlsx`, at, uid, last);
  }
  // 2) 12 aylık tahsilat listesi
  await applyMovementImport(prisma, await readMovementWorkbook(await movementSheet()), {
    fileName: `${DEMO} · tahsilat-12-ay.xlsx`,
    userId: uid,
  });

  const refOf = new Map<number, string>();
  for (const r of last!.rows) {
    const f = firms.find((x) => x.title === r.title);
    if (f) refOf.set(f.n, firmRefOf(r.firmKey));
  }
  const ref = (n: number) => refOf.get(n)!;
  const mobileOf = (n: number) => last!.rows.find((r) => firmRefOf(r.firmKey) === ref(n))?.mobile ?? "905990000000";
  const firmId = async (n: number) => {
    const f = firms.find((x) => x.n === n)!;
    const rec = await prisma.receivableFirm.upsert({
      where: { firmRef: ref(n) },
      create: { firmRef: ref(n), title: f.title },
      update: {},
    });
    return rec.id;
  };
  let wamid = 0;
  const msg = async (n: number, daysAgo: number, status: "SENT" | "DELIVERED" | "READ" | "FAILED", extra: Partial<Prisma.ReceivableMessageUncheckedCreateInput> = {}) => {
    const sentAt = new Date(Date.now() - daysAgo * 86_400_000);
    await prisma.receivableMessage.create({
      data: {
        firmId: await firmId(n),
        phone: mobileOf(n),
        templateName: "odeme_hatirlatma",
        params: ["Akkaş OSGB'den", firms.find((x) => x.n === n)!.title, "", ""],
        balance: firms.find((x) => x.n === n)!.units.reduce((s, u) => s + u.balance, 0),
        wamid: `demo-${Date.now()}-${++wamid}`,
        status,
        sentById: uid,
        sentAt,
        deliveredAt: status !== "SENT" && status !== "FAILED" ? new Date(sentAt.getTime() + 60_000) : null,
        readAt: status === "READ" ? new Date(sentAt.getTime() + 3_600_000) : null,
        failedAt: status === "FAILED" ? new Date(sentAt.getTime() + 60_000) : null,
        error: status === "FAILED" ? "131026: Mesaj bu numaraya iletilemedi" : null,
        ...extra,
      },
    });
  };
  const reply = async (
    n: number,
    hoursAgo: number,
    text: string,
    action: "PAID_CLAIM" | "CALL_ME" | "STATEMENT" | null,
    handled = false,
  ) => {
    await prisma.receivableReply.create({
      data: {
        firmId: await firmId(n),
        phone: mobileOf(n),
        wamid: `demo-r-${Date.now()}-${++wamid}`,
        text,
        buttonText: action ? text : null,
        action,
        receivedAt: new Date(Date.now() - hoursAgo * 3_600_000),
        handledAt: handled ? new Date(Date.now() - (hoursAgo - 2) * 3_600_000) : null,
        handledById: handled ? uid : null,
      },
    });
  };

  // 3) Senaryolar
  await updateFirm(prisma, { firmRef: ref(2), mode: "NO_MESSAGE", modeNote: "Düzenli ödüyor" }, uid);
  await updateFirm(prisma, { firmRef: ref(3), mode: "CALL_ONLY", modeNote: "Muhasebe müdürüyle görüşülecek" }, uid);
  await msg(4, 52, "READ");
  await msg(4, 35, "READ");
  await msg(4, 18, "READ");
  for (const [n, text, action, h] of [
    [5, "Ödeme yaptım", "PAID_CLAIM", 3],
    [6, "Beni arayın", "CALL_ME", 5],
    [7, "Ekstre istiyorum", "STATEMENT", 50],
    [8, "Hafta sonu ödeyeceğiz, teşekkürler", null, 2],
  ] as const) {
    await msg(n, 1.2, "READ");
    await reply(n, h, text, action);
  }
  await msg(9, 6, "READ");
  await reply(9, 30, "Beni arayın", "CALL_ME", true);
  await msg(9, 1.1, "READ", {
    templateName: "",
    params: [],
    balance: null,
    manual: true,
    text: "Merhaba, sizi bugün öğleden sonra arayacağız. Teşekkürler.",
  });
  await addReminder(prisma, { firmRef: ref(9), kind: "REMIND", date: addDays(today, 10), note: "Telefonda 10 gün sonra hatırlatın dedi" }, uid);
  await addReminder(prisma, { firmRef: ref(10), kind: "REMIND", date: today, note: "Müşteri bugün hatırlatılmasını istedi" }, uid);
  await addReminder(prisma, { firmRef: ref(11), kind: "REMIND", monthlyDay: 15, note: "Her ay 15'inde" }, uid);
  // Selin Turizm: numara Kokpit'ten güncellendi (sonraki Excel'lerde de bu numara)
  await updateFirmMobile(prisma, { firmRef: ref(12), mobile: "0599 111 12 12" }, uid);
  // Kaya İnşaat: arka arkaya 3 kez aranıp ulaşılamadı → "3 kez ulaşılamadı" uyarısı
  {
    const id = await firmId(3);
    for (const d of [-5, -4, -3]) {
      await prisma.receivableFirmLog.create({
        data: { firmId: id, text: `Arandı: ulaşılamadı (sıraya dönüş ${addDays(today, d + 1)})`, userId: uid },
      });
    }
  }
  await msg(13, 5, "READ");
  await msg(14, 3, "FAILED");
  await updateFirm(prisma, { firmRef: ref(16), monthlyAmount: 1_200 }, uid);
  // Kurulum kayıtları (ayar, hatırlatma) birkaç gün önce yapılmış olsun: "Bugün yapılanlar"da görünmesin
  await prisma.receivableFirmLog.updateMany({
    where: { firm: { firmRef: { in: [...refOf.values()] } } },
    data: { createdAt: new Date(Date.now() - 3 * 86_400_000) },
  });
  await prisma.receivableReminder.updateMany({
    where: { firm: { firmRef: { in: [...refOf.values()] } } },
    data: { createdAt: new Date(Date.now() - 3 * 86_400_000) },
  });
  // Bugün yapılanlar: iki arama sonucu
  await recordCallOutcome(prisma, { firmRef: ref(21), outcome: "unreachable" }, uid);
  await recordCallOutcome(prisma, { firmRef: ref(22), outcome: "paid_claim", note: "Dün havale yaptık dedi" }, uid);
  // Son yüklemede yok: biri onaylandı (borç devam ediyor)
  await resolveMissing(prisma, { firmRef: ref(28), action: "confirm" }, uid);
  // Dolgu: birkaç firmaya eski mesaj (iletişim özeti dolu görünsün)
  for (const f of firms.filter((x) => x.n >= 40 && x.n % 3 === 0 && x.mobile)) await msg(f.n, 20 + (f.n % 7), "DELIVERED");

  console.log(`Yüklendi: ${firms.length} DEMO firma, 4 bakiye yüklemesi (son: bugün), 12 aylık tahsilat listesi.`);
  console.log(`${STALE_UNIT} bakiyeleri ${STALE_DAYS_AGO} gün önceki dosyadan (eski bakiye uyarısı).`);
  console.log("Senaryolar:");
  for (const f of firms.filter((x) => x.scenario !== "Dolgu")) console.log(`  · ${f.title}: ${f.scenario}`);
  console.log('Silmek için: … demo-tahsilat sil');
}

/* ---------- Giriş ---------- */

async function main() {
  const cmd = process.argv[2];
  const db = process.env.DATABASE_URL ?? "";
  if (/prod/i.test(db.split("/").pop() ?? "") || /prod/i.test(db.split("@").pop() ?? "")) {
    throw new Error("Canlı (prod) veritabanında çalışmaz. Yalnız test ortamı için.");
  }
  if (cmd === "yukle") await load();
  else if (cmd === "sil") await remove();
  else throw new Error("Kullanım: demo-tahsilat yukle | sil");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
