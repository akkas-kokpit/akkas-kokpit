/**
 * Cari Borçlar: hangi ay ödeme yapıldı?
 *
 * İki kaynak
 * 1. DİA tahsilat / cari hareket Excel'i (kesin). Satır başına: ünvan, tarih,
 *    tahsilat tutarı (Alacak / Tahsilat / Tutar). Borç (fatura) sütunu varsa o da
 *    okunur. Dosyadaki ilk ve son tarih arasındaki eski hareketler (aynı grup
 *    şirketi) silinip yerine bu dosya yazılır: aynı ay iki kez yüklenince çift saymaz.
 * 2. Bakiye yüklemeleri (tahmin). Tahsilat dosyası olmayan aylarda: ay sonundaki
 *    bakiye bir önceki aydan düştüyse "ödedi (tahmini)", düşmediyse "ödemedi
 *    (tahmini)". Aynı ay fatura kesilip ödeme alınırsa bakiye değişmez; bu yüzden
 *    ekranda "tahmini" yazar.
 */
import ExcelJS from "exceljs";
import { resolveUnitsByCode } from "./cari-code-units.js";

import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { fromDateOnly, todayInIstanbul, toDateOnly } from "../utils/istanbul-date.js";
import { companyKey, type Db } from "./customer-registry.js";
import { firmRefOf } from "./receivable-collection.service.js";
import {
  cellValue,
  clean,
  digits,
  invalidFile,
  isTotalRow,
  assertCodeKeysMigrated,
  codeRefOf,
  matchReceivables,
  parseAmount,
  parseDate,
  type ReceivableRow,
} from "./receivable-import.service.js";

/* =================================================================
 * Excel okuma
 * ================================================================= */

type Field = "title" | "unit" | "code" | "taxNumber" | "tcNo" | "date" | "paid" | "invoiced" | "amount" | "kind";

const ALIASES: Record<Field, string[]> = {
  title: [
    "unvan", "unvani", "cari unvan", "cari unvani", "cari hesap unvani", "firma unvani",
    "musteri unvani", "cari adi", "cari hesap adi", "musteri", "musteri adi",
  ],
  unit: [
    "grup sirketleri", "grup sirketi", "grup sirket", "firma adi", "birim", "sube", "sirket",
    "firma", "firma kodu", "sirket kodu", "isletme", "alt cari", "cari grubu", "grup", "kurum",
  ],
  code: ["cari kodu", "cari kart kodu", "cari hesap kodu", "cari kod"],
  taxNumber: ["vergi numarasi", "vergi no", "vkn", "vergi kimlik no"],
  tcNo: ["tc kimlik no", "tc no", "tckn"],
  date: [
    "tarih", "fis tarihi", "islem tarihi", "evrak tarihi", "belge tarihi", "tahsilat tarihi",
    "odeme tarihi", "hareket tarihi", "kayit tarihi",
  ],
  paid: [
    "alacak", "alacak tutari", "alacak tl", "alacak try", "tahsilat", "tahsilat tutari",
    "tahsil edilen", "odenen", "odenen tutar", "odeme tutari",
  ],
  invoiced: ["borc", "borc tutari", "borc tl", "borc try", "fatura tutari", "faturalanan"],
  amount: ["tutar", "tutar tl", "tutar try", "tutari", "odeme", "miktar"],
  kind: ["fis turu", "fis tipi", "islem turu", "islem tipi", "evrak turu", "hareket turu", "belge turu", "tur", "tip"],
};

const LABELS: Record<Field, string> = {
  title: "Ünvan",
  unit: "Grup şirketi",
  code: "Cari kodu",
  taxNumber: "Vergi no",
  tcNo: "TC kimlik no",
  date: "Tarih",
  paid: "Tahsilat",
  invoiced: "Fatura (borç)",
  amount: "Tutar",
  kind: "Fiş türü",
};

const ALIAS_TO_FIELD = new Map<string, Field>();
for (const [field, list] of Object.entries(ALIASES) as [Field, string[]][]) {
  for (const a of list) ALIAS_TO_FIELD.set(a, field);
}

/** Fiş türü fatura / borç dekontu ise tutar fatura sayılır, gerisi tahsilat */
const INVOICE_KIND = /fatura|borc dekont|satis|devir/;

export type MovementRow = {
  row: number;
  title: string;
  unit: string | null;
  code: string | null;
  taxNumber: string | null;
  tcNo: string | null;
  date: string;
  paid: number;
  invoiced: number;
};

export type ParsedMovementSheet = {
  sheetName: string;
  headerRow: number;
  columns: { label: string; header: string }[];
  rows: MovementRow[];
  skipped: { noTitle: number; noDate: number[]; noAmount: number };
};

const MAX_ROWS = 200_000;

export async function readMovementWorkbook(source: Buffer | string): Promise<ParsedMovementSheet> {
  const workbook = new ExcelJS.Workbook();
  try {
    if (typeof source === "string") await workbook.xlsx.readFile(source);
    else await workbook.xlsx.load(source as unknown as ExcelJS.Buffer);
  } catch {
    throw invalidFile("Dosya okunamadı. Excel (.xlsx) dosyası olduğundan emin olun.");
  }

  type Map_ = Map<Field, { col: number; header: string }>;
  let found: { sheet: ExcelJS.Worksheet; headerRow: number; map: Map_ } | null = null;
  for (const sheet of workbook.worksheets) {
    for (let r = 1; r <= Math.min(15, sheet.rowCount); r++) {
      const map: Map_ = new Map();
      sheet.getRow(r).eachCell((cell, col) => {
        const header = clean(cell.text ?? "");
        const field = ALIAS_TO_FIELD.get(normalizeSearch(header));
        if (field && !map.has(field)) map.set(field, { col, header });
      });
      if (!map.has("title") && map.has("unit")) {
        map.set("title", map.get("unit")!);
        map.delete("unit");
      }
      if (map.has("title") && map.has("date") && (map.has("paid") || map.has("amount"))) {
        found = { sheet, headerRow: r, map };
        break;
      }
    }
    if (found) break;
  }
  if (!found) {
    throw invalidFile(
      "Tahsilat dosyasında \"Ünvan\", \"Tarih\" ve \"Alacak\" (ya da \"Tahsilat\" / \"Tutar\") sütunları bulunamadı. " +
        "DİA'dan cari hareket ya da tahsilat listesi alın.",
    );
  }

  const { sheet, headerRow, map } = found;
  const text = (row: ExcelJS.Row, f: Field) => {
    const c = map.get(f);
    return c ? clean(row.getCell(c.col).text ?? "") || null : null;
  };
  const amount = (row: ExcelJS.Row, f: Field): number | null => {
    const c = map.get(f);
    if (!c) return 0;
    const v = cellValue(row.getCell(c.col));
    if (v === null || v === undefined || v === "") return 0;
    const a = parseAmount(v);
    return a ? Math.abs(a.amount) : null;
  };

  const rows: MovementRow[] = [];
  const skipped = { noTitle: 0, noDate: [] as number[], noAmount: 0 };
  sheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
    if (rowNumber <= headerRow) return;
    const title = text(excelRow, "title");
    if (!title || isTotalRow(title)) {
      skipped.noTitle++;
      return;
    }
    const date = parseDate(map.has("date") ? cellValue(excelRow.getCell(map.get("date")!.col)) : null);
    if (!date) {
      skipped.noDate.push(rowNumber);
      return;
    }
    let paid = amount(excelRow, "paid");
    let invoiced = amount(excelRow, "invoiced");
    if (!map.has("paid")) {
      // Tek "Tutar" sütunu: fiş türüne göre fatura ya da tahsilat
      const value = amount(excelRow, "amount");
      const isInvoice = INVOICE_KIND.test(normalizeSearch(text(excelRow, "kind") ?? ""));
      paid = isInvoice ? 0 : value;
      invoiced = isInvoice ? value : invoiced;
    }
    if (paid === null || invoiced === null) {
      skipped.noAmount++;
      return;
    }
    if (paid === 0 && invoiced === 0) return; // açıklama satırı
    const tax = text(excelRow, "taxNumber");
    rows.push({
      row: rowNumber,
      title,
      unit: text(excelRow, "unit"),
      code: text(excelRow, "code"),
      taxNumber: tax ? digits(tax) || tax : null,
      tcNo: digits(text(excelRow, "tcNo")) || null,
      date,
      paid: Math.round(paid * 100) / 100,
      invoiced: Math.round(invoiced * 100) / 100,
    });
  });

  if (rows.length > MAX_ROWS) throw invalidFile(`Dosyada ${rows.length} hareket var; en fazla ${MAX_ROWS} yüklenebilir.`);
  if (rows.length === 0) throw invalidFile("Dosyada tarihi ve tutarı okunabilen hareket bulunamadı.");

  return {
    sheetName: sheet.name,
    headerRow,
    columns: [...map.entries()].map(([f, c]) => ({ label: LABELS[f], header: c.header })),
    rows,
    skipped,
  };
}

/* =================================================================
 * Önizleme ve kayıt
 * ================================================================= */

const round2 = (n: number) => Math.round(n * 100) / 100;
const monthOf = (day: string) => day.slice(0, 7);

async function prepare(db: Db, sheet: ParsedMovementSheet, unitInput?: string | null) {
  await assertCodeKeysMigrated(db);
  const chosen = unitInput?.trim() || null;
  const hasUnitColumn = sheet.rows.some((r) => r.unit);
  // Firma cari koduyla tanınır: kayıtlı kodun grup şirketi dosyadaki yazımdan bağımsız
  const rows = await resolveUnitsByCode(
    db,
    sheet.rows.map((r) => ({ ...r, unit: hasUnitColumn ? r.unit : chosen })),
  );
  const matched = await matchReceivables(
    db,
    rows.map((r) => ({ ...r, phoneRaw: null, mobile: null, hasOtherPhone: false, balance: 0 }) as unknown as ReceivableRow),
  );
  // Kokpit'te kayıtlı olmayan firmalar: bakiye yüklemelerindeki aynı firmaya bağla
  // (cari kodu > vergi no > ünvan). Böylece takvim bakiye listesindeki firmada görünür.
  const known = await db.receivableBalance.findMany({
    where: { customerId: null },
    orderBy: { importId: "desc" },
    distinct: ["firmKey"],
    select: { firmKey: true, code: true, taxNumber: true, title: true },
    take: 50_000,
  });
  const byCode = new Map<string, string>();
  const byTax = new Map<string, string>();
  const byTitle = new Map<string, string>();
  for (const k of known) {
    const ref = firmRefOf(k.firmKey);
    if (k.code && !byCode.has(normalizeSearch(k.code))) byCode.set(normalizeSearch(k.code), ref);
    if (k.taxNumber && !byTax.has(digits(k.taxNumber))) byTax.set(digits(k.taxNumber), ref);
    const t = companyKey(k.title) || normalizeSearch(k.title);
    if (t && !byTitle.has(t)) byTitle.set(t, ref);
  }
  const linkRef = (r: (typeof rows)[number], ref: string) => {
    // Cari kodu varsa bakiye listesiyle aynı anahtar (grup şirketi + cari kodu)
    if (r.code?.trim()) return codeRefOf(r.unit, r.code);
    if (ref.startsWith("c:")) return ref;
    return (
      (r.code && byCode.get(normalizeSearch(r.code))) ||
      (r.taxNumber && byTax.get(digits(r.taxNumber))) ||
      byTitle.get(companyKey(r.title) || normalizeSearch(r.title)) ||
      ref
    );
  };
  const balanceRefs = new Set(known.map((k) => firmRefOf(k.firmKey)));
  const items = rows.map((r, i) => ({
    ...r,
    firmRef: linkRef(r, firmRefOf(matched[i].firmKey)),
    customerId: matched[i].customerId,
    customerName: matched[i].customerName,
    unitKey: normalizeSearch(r.unit ?? ""),
  }));
  const dates = items.map((r) => r.date).sort();
  return {
    items,
    balanceRefs,
    fromDate: dates[0],
    toDate: dates[dates.length - 1],
    unit: hasUnitColumn ? null : chosen,
    unitIgnored: hasUnitColumn && !!chosen,
  };
}

export async function previewMovementImport(db: Db, sheet: ParsedMovementSheet, unit?: string | null) {
  const p = await prepare(db, sheet, unit);
  const firms = new Map<
    string,
    { title: string; customerName: string | null; linked: boolean; paid: number; invoiced: number; count: number }
  >();
  const months = new Map<string, { paid: number; invoiced: number }>();
  const units = new Map<string, { paid: number; firms: Set<string> }>();
  for (const r of p.items) {
    const f = firms.get(r.firmRef) ?? {
      title: r.title,
      customerName: r.customerName,
      linked: !!r.customerId || p.balanceRefs.has(r.firmRef),
      paid: 0,
      invoiced: 0,
      count: 0,
    };
    f.paid = round2(f.paid + r.paid);
    f.invoiced = round2(f.invoiced + r.invoiced);
    f.count++;
    firms.set(r.firmRef, f);
    const m = months.get(monthOf(r.date)) ?? { paid: 0, invoiced: 0 };
    m.paid = round2(m.paid + r.paid);
    m.invoiced = round2(m.invoiced + r.invoiced);
    months.set(monthOf(r.date), m);
    const u = units.get(r.unit ?? "Belirtilmemiş") ?? { paid: 0, firms: new Set() };
    u.paid = round2(u.paid + r.paid);
    u.firms.add(r.firmRef);
    units.set(r.unit ?? "Belirtilmemiş", u);
  }
  const unitKeys = [...new Set(p.items.map((r) => r.unitKey))];
  const replaced = await db.receivableMovement.count({
    where: { unitKey: { in: unitKeys }, date: { gte: toDateOnly(p.fromDate), lte: toDateOnly(p.toDate) } },
  });
  const list = [...firms.values()];
  const warnings: string[] = [];
  if (!sheet.columns.some((c) => c.label === "Fatura (borç)") && !sheet.columns.some((c) => c.label === "Fiş türü")) {
    warnings.push("Fatura (Borç) sütunu yok: yalnız tahsilatlar okunur.");
  }
  if (sheet.skipped.noDate.length) {
    warnings.push(`${sheet.skipped.noDate.length} satırın tarihi okunamadı (satır ${sheet.skipped.noDate.slice(0, 10).join(", ")}…).`);
  }
  if (sheet.skipped.noAmount) warnings.push(`${sheet.skipped.noAmount} satırın tutarı sayı değil; atlandı.`);
  if (p.unitIgnored) warnings.push("Dosyada grup şirketi sütunu var; seçtiğiniz grup şirketi yok sayıldı.");
  return {
    sheetName: sheet.sheetName,
    headerRow: sheet.headerRow,
    columns: sheet.columns,
    warnings,
    fromDate: p.fromDate,
    toDate: p.toDate,
    unit: p.unit,
    rows: p.items.length,
    firms: list.length,
    matchedFirms: list.filter((f) => f.customerName).length,
    /** Kokpit firması ya da bakiye listesindeki bir firmayla eşleşen */
    linkedFirms: list.filter((f) => f.linked).length,
    totalPaid: round2(list.reduce((s, f) => s + f.paid, 0)),
    totalInvoiced: round2(list.reduce((s, f) => s + f.invoiced, 0)),
    replaced,
    months: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, v]) => ({ month, ...v })),
    units: [...units.entries()].map(([name, v]) => ({ name, paid: v.paid, firms: v.firms.size })),
    top: list
      .sort((a, b) => b.paid - a.paid)
      .slice(0, 20)
      .map((f) => ({
        title: f.title,
        customerName: f.customerName,
        linked: f.linked,
        paid: f.paid,
        invoiced: f.invoiced,
        count: f.count,
      })),
  };
}

export type MovementPreview = Awaited<ReturnType<typeof previewMovementImport>>;

export async function applyMovementImport(
  prisma: PrismaClient,
  sheet: ParsedMovementSheet,
  options: { fileName: string; userId: number | null; unit?: string | null },
) {
  const preview = await previewMovementImport(prisma, sheet, options.unit);
  const p = await prepare(prisma, sheet, options.unit);
  const unitKeys = [...new Set(p.items.map((r) => r.unitKey))];
  return prisma.$transaction(
    async (tx) => {
      const removed = await tx.receivableMovement.deleteMany({
        where: { unitKey: { in: unitKeys }, date: { gte: toDateOnly(p.fromDate), lte: toDateOnly(p.toDate) } },
      });
      const imp = await tx.receivablePaymentImport.create({
        data: {
          fileName: (p.unit ? `${p.unit} · ${options.fileName}` : options.fileName).slice(0, 250),
          unit: p.unit,
          fromDate: toDateOnly(p.fromDate),
          toDate: toDateOnly(p.toDate),
          rowCount: p.items.length,
          matched: p.items.filter((r) => r.customerId).length,
          totalPaid: preview.totalPaid,
          totalInvoiced: preview.totalInvoiced,
          details: { columns: preview.columns, warnings: preview.warnings, replaced: removed.count },
          createdById: options.userId,
        },
      });
      for (let i = 0; i < p.items.length; i += 1000) {
        await tx.receivableMovement.createMany({
          data: p.items.slice(i, i + 1000).map((r) => ({
            importId: imp.id,
            excelRow: r.row,
            firmRef: r.firmRef,
            customerId: r.customerId,
            title: r.title.slice(0, 300),
            unit: r.unit,
            unitKey: r.unitKey,
            date: toDateOnly(r.date),
            paid: r.paid,
            invoiced: r.invoiced,
          })),
        });
      }
      return { id: imp.id, rows: p.items.length, replaced: removed.count, fromDate: p.fromDate, toDate: p.toDate };
    },
    { timeout: 120_000 },
  );
}

export async function listMovementImports(db: Db, limit = 20) {
  const rows = await db.receivablePaymentImport.findMany({
    orderBy: { id: "desc" },
    take: limit,
    select: {
      id: true,
      fileName: true,
      fromDate: true,
      toDate: true,
      rowCount: true,
      totalPaid: true,
      createdAt: true,
      createdBy: { select: { firstName: true, lastName: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    fileName: r.fileName,
    fromDate: fromDateOnly(r.fromDate),
    toDate: fromDateOnly(r.toDate),
    rowCount: r.rowCount,
    totalPaid: Number(r.totalPaid),
    createdAt: r.createdAt.toISOString(),
    createdBy: r.createdBy ? `${r.createdBy.firstName} ${r.createdBy.lastName}`.trim() : null,
  }));
}

/* =================================================================
 * Ödeme takvimi (firma paneli)
 * ================================================================= */

/**
 * partial: o ayın faturasının bir kısmı ödendi (DİA "Tahsil Edilen")
 * gone: fatura önceki Excel'de açıktı, son Excel'de yok; ödeme bilgisi gelmedi
 *       ("ödendi" sayılmaz, "ödemedi" de denmez: ayrı renk)
 */
export type CalendarStatus = "paid" | "partial" | "unpaid" | "gone" | "nodebt" | "none";

export type PaymentMonth = {
  /** "2026-03" */
  month: string;
  status: CalendarStatus;
  /** Tahsilat (kesin) ya da bakiye düşüşü (tahmini) */
  paid: number | null;
  /** Kesilen fatura (yalnız tahsilat dosyasından) */
  invoiced: number | null;
  /** Bakiye yüklemelerinden tahmin */
  estimated: boolean;
  /** Ay sonu bakiyesi (bakiye yüklemesi varsa) */
  balance: number | null;
  /** İçinde bulunulan ay, henüz ödeme yok */
  pending?: boolean;
  /** DİA faturalarından: o ayın faturasının ödenmemiş kısmı */
  openLeft?: number;
  /** DİA faturalarından: son Excel'de listeden çıkan (ödeme bilgisi gelmeyen) fatura tutarı */
  closed?: number;
  /** O ay gelen para: yüklemeler arası bakiye düşüşü (firmalar fatura fatura değil, gönderdikleri kadar öder) */
  cash?: boolean;
};

export type PaymentCalendar = {
  months: PaymentMonth[];
  summary: {
    /** Bilgisi olan ay (ödedi / ödemedi) */
    known: number;
    /** Ödeme olan ay (kısmi dahil) */
    paid: number;
    /** Bunlardan faturanın yalnız bir kısmı ödenen ay */
    partial: number;
    lastPaidMonth: string | null;
    /** Sondan geriye art arda ödenmeyen ay */
    unpaidStreak: number;
    /** movements: hepsi tahsilat dosyasından · estimate: hepsi tahmin · mixed · none */
    source: "movements" | "estimate" | "mixed" | "none";
  };
};

const istanbulDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function lastMonths(today: string, count: number): string[] {
  const [y, m] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

type CalendarData = {
  months: string[];
  covered: Set<string>;
  movements: Map<string, Map<string, { paid: number; invoiced: number }>>;
  /** Firma -> her bakiye yüklemesinde toplam bakiye (yüklemeler eskiden yeniye) */
  balances: Map<string, number[]>;
  /** Firma -> o yüklemede satırı var mı (yoksa bakiye 0 değil, bilinmiyor) */
  present: Map<string, boolean[]>;
  importMonths: string[];
  /** DİA ayrıntılı listesindeki faturalar: firma → fatura ayı → kesilen / tahsil edilen / kalan */
  invoices: Map<string, Map<string, InvoiceMonthSum>>;
};

/** Bir ayın faturaları: kesilen, tahsil edilen (açık faturadaki + kapanan), kalan */
type InvoiceMonthSum = { amount: number; paid: number; left: number; closed: number };

type StoredInvoice = { type: string; date: string | null; no: string | null; amount: number | null; paid: number | null; left: number };

/**
 * DİA ayrıntılı listesindeki faturaları ay ay anlamlandırır (fatura tarihi ayına göre):
 *  - Fatura Tutarı = o ay kesilen
 *  - Tahsil Edilen = o faturaya yapılan ödeme (kısmi ödeme)
 *  - Kalan = ödenmemiş kısım
 *  - Önceki yüklemelerde olup son yüklemede olmayan fatura "listeden çıktı": ödeme bilgisi
 *    gelmediği için ödendi sayılmaz (closed), takvimde ayrı renkte görünür.
 *  - Sonraki özet Excel'de bakiye 0 / alacaklı ise borç kapanmıştır: açık faturalar ödendi.
 * Devreden (AF) satırı bir aya ait olmadığı için takvime girmez.
 */
async function loadInvoiceMonths(
  db: Db,
  firmRefs: string[] | null,
  balanceImports: { id: number; createdAt: Date }[],
  first: Date,
) {
  const result = new Map<string, Map<string, InvoiceMonthSum>>();
  const last = balanceImports[balanceImports.length - 1];
  if (!last) return result;
  // Takvim penceresindeki yüklemeler (ve son yükleme)
  const ids = balanceImports.filter((imp) => imp.createdAt >= first || imp.id === last.id).map((imp) => imp.id);
  const rows = await db.receivableBalance.findMany({
    where: {
      importId: { in: ids },
      OR: [{ invoices: { not: Prisma.DbNull } }, { invoiceMonths: { not: Prisma.DbNull } }],
      ...(firmRefs ? { AND: [{ OR: firmRefs.map((ref) => ({ firmKey: { startsWith: `${ref}|` } })) }] } : {}),
    },
    orderBy: { importId: "asc" },
    select: { importId: true, firmKey: true, unit: true, missing: true, invoices: true, invoiceMonths: true },
  });
  const keyOf = (unit: string | null, i: StoredInvoice) => `${unit ?? ""}|${i.no ?? `${i.date}|${i.amount}`}`;
  type Firm = {
    latest: Map<string, StoredInvoice>;
    latestUnits: Set<string>;
    seen: Map<string, StoredInvoice>;
    /** Sonraki özet Excel'de bakiye ≤ 0: bu faturalar ödendi (bilgi var) */
    settled: Map<string, StoredInvoice>;
    months: { month: string; amount: number; left: number }[];
  };
  const firms = new Map<string, Firm>();
  const invoicesOf = (r: (typeof rows)[number]) =>
    ((r.invoices as StoredInvoice[] | null) ?? []).filter((i) => i.type.toLocaleUpperCase("tr-TR") !== "AF" && i.date);
  const monthsOf = (r: (typeof rows)[number]) =>
    (r.invoiceMonths as { month: string; amount: number; left: number }[] | null) ?? [];
  // Firma + grup şirketi başına fatura ayrıntısı olan EN SON yükleme: arada özet Excel (faturasız)
  // yüklense de takvim son ayrıntılı Excel'e göre kalır, bozulmaz.
  const latestDetailed = new Map<string, number>();
  for (const r of rows) {
    if (r.missing) continue; // son Excel'de yoktu: eski satırın kopyası, kapanan fatura anlaşılamaz
    if (!invoicesOf(r).length && !monthsOf(r).length) continue;
    const key = `${firmRefOf(r.firmKey)}|${r.unit ?? ""}`;
    latestDetailed.set(key, Math.max(latestDetailed.get(key) ?? 0, r.importId));
  }
  // Ayrıntılı Excel'den sonra özet Excel'de borcu kapanmış (bakiye ≤ 0) firma + grup şirketi:
  // ayrıntılı listedeki açık faturalar ödenmiş sayılır
  const closedLater = new Set<string>();
  const staleKeys = [...latestDetailed].filter(([, id]) => id < last.id).map(([key]) => key);
  if (staleKeys.length) {
    const lastRows = await db.receivableBalance.findMany({
      where: { importId: last.id, OR: [{ missing: true }, { balance: { lte: 0 } }] },
      select: { firmKey: true, unit: true, missing: true, balance: true },
    });
    const stale = new Set(staleKeys);
    for (const r of lastRows) {
      const key = `${firmRefOf(r.firmKey)}|${r.unit ?? ""}`;
      if (!stale.has(key)) continue;
      if (!r.missing) {
        closedLater.add(key);
      } else if (Number(r.balance) <= 0) {
        // Eski, yerine yenisi gelen satır (ör. grup şirketi belirtilmemiş eski liste; bakiyesi 0'a
        // indirildi): faturaları hiç sayılmaz, yoksa aynı ay iki kez sayılır
        latestDetailed.delete(key);
      }
      // Bakiyesi duran ama son Excel'de olmayan firma ("Yeni listede yok"): renkler silinmez,
      // son ayrıntılı Excel'deki hâliyle kalır (ödendi sayılmaz, ödenmedi diye de değiştirilmez)
    }
  }
  for (const r of rows) {
    const ref = firmRefOf(r.firmKey);
    const f: Firm = firms.get(ref) ?? { latest: new Map(), latestUnits: new Set(), seen: new Map(), settled: new Map(), months: [] };
    firms.set(ref, f);
    const list = invoicesOf(r);
    const newest = latestDetailed.get(`${ref}|${r.unit ?? ""}`);
    if (newest === undefined) continue;
    if (r.importId === newest && closedLater.has(`${ref}|${r.unit ?? ""}`)) {
      // Sonra borcu kapandı (bakiye ≤ 0): bu faturalar ödenmiş
      if (r.missing) continue;
      f.latestUnits.add(r.unit ?? "");
      for (const i of list) f.settled.set(keyOf(r.unit, i), i);
    } else if (r.importId === newest) {
      if (r.missing) continue;
      f.latestUnits.add(r.unit ?? "");
      for (const i of list) f.latest.set(keyOf(r.unit, i), i);
      // Eski yüklemeler: tek tek fatura yok, yalnız ay toplamı
      if (!list.length) f.months.push(...monthsOf(r));
    } else if (r.importId < newest) {
      for (const i of list) f.seen.set(keyOf(r.unit, i), i);
    }
  }
  for (const [ref, f] of firms) {
    const byMonth = new Map<string, InvoiceMonthSum>();
    const add = (month: string, v: Partial<InvoiceMonthSum>) => {
      const cur = byMonth.get(month) ?? { amount: 0, paid: 0, left: 0, closed: 0 };
      byMonth.set(month, {
        amount: round2(cur.amount + (v.amount ?? 0)),
        paid: round2(cur.paid + (v.paid ?? 0)),
        left: round2(cur.left + (v.left ?? 0)),
        closed: round2(cur.closed + (v.closed ?? 0)),
      });
    };
    for (const i of f.latest.values()) {
      const amount = i.amount ?? round2(i.left + (i.paid ?? 0));
      add(i.date!.slice(0, 7), { amount, paid: i.paid ?? Math.max(0, round2(amount - i.left)), left: i.left });
    }
    for (const m of f.months) add(m.month, { amount: m.amount, paid: Math.max(0, round2(m.amount - m.left)), left: m.left });
    // Borcu sonradan kapandı (özet Excel'de bakiye ≤ 0) → ödendi
    for (const i of f.settled.values()) {
      const amount = i.amount ?? round2(i.left + (i.paid ?? 0));
      add(i.date!.slice(0, 7), { amount, paid: amount, left: 0 });
    }
    // Önceki Excel'de açık, son Excel'de yok → listeden çıktı (ödeme bilgisi yok; ödendi sayılmaz)
    for (const [key, i] of f.seen) {
      const unit = key.split("|")[0];
      if (f.latest.has(key) || f.settled.has(key) || !f.latestUnits.has(unit)) continue;
      const amount = i.amount ?? round2(i.left + (i.paid ?? 0));
      if (closedLater.has(`${ref}|${unit}`)) add(i.date!.slice(0, 7), { amount, paid: amount, left: 0 });
      else add(i.date!.slice(0, 7), { amount, paid: i.paid ?? 0, left: 0, closed: round2(amount - (i.paid ?? 0)) });
    }
    if (byMonth.size) result.set(ref, byMonth);
  }
  return result;
}

async function loadCalendarData(db: Db, firmRefs: string[] | null, today: string, count: number): Promise<CalendarData> {
  const months = lastMonths(today, count);
  const first = toDateOnly(`${months[0]}-01`);
  const [imports, movementRows, balanceImports] = await Promise.all([
    db.receivablePaymentImport.findMany({ where: { toDate: { gte: first } }, select: { fromDate: true, toDate: true } }),
    db.receivableMovement.findMany({
      where: { date: { gte: first }, ...(firmRefs ? { firmRef: { in: firmRefs } } : {}) },
      select: { firmRef: true, date: true, paid: true, invoiced: true },
    }),
    db.receivableImport.findMany({ orderBy: { id: "asc" }, select: { id: true, createdAt: true } }),
  ]);
  const covered = new Set<string>();
  for (const imp of imports) {
    for (const m of months) {
      if (fromDateOnly(imp.fromDate) <= `${m}-31` && fromDateOnly(imp.toDate) >= `${m}-01`) covered.add(m);
    }
  }
  const movements = new Map<string, Map<string, { paid: number; invoiced: number }>>();
  for (const mv of movementRows) {
    const byMonth = movements.get(mv.firmRef) ?? new Map();
    const m = monthOf(fromDateOnly(mv.date));
    const v = byMonth.get(m) ?? { paid: 0, invoiced: 0 };
    v.paid = round2(v.paid + Number(mv.paid));
    v.invoiced = round2(v.invoiced + Number(mv.invoiced));
    byMonth.set(m, v);
    movements.set(mv.firmRef, byMonth);
  }
  const index = new Map(balanceImports.map((imp, i) => [imp.id, i]));
  const balanceRows = await db.receivableBalance.findMany({
    where: firmRefs
      ? { OR: firmRefs.map((ref) => ({ firmKey: { startsWith: `${ref}|` } })) }
      : {},
    select: { importId: true, firmKey: true, balance: true },
  });
  const balances = new Map<string, number[]>();
  const present = new Map<string, boolean[]>();
  for (const r of balanceRows) {
    const ref = firmRefOf(r.firmKey);
    const seen = present.get(ref) ?? new Array<boolean>(balanceImports.length).fill(false);
    seen[index.get(r.importId)!] = true;
    present.set(ref, seen);
    const list = balances.get(ref) ?? new Array<number>(balanceImports.length).fill(0);
    // Grup şirketleri ayrı: alacaklı şirket borçtan düşülmez
    list[index.get(r.importId)!] = round2(list[index.get(r.importId)!] + Math.max(0, Number(r.balance)));
    balances.set(ref, list);
  }
  const invoices = await loadInvoiceMonths(db, firmRefs, balanceImports, first);
  return {
    months,
    covered,
    movements,
    balances,
    present,
    importMonths: balanceImports.map((imp) => monthOf(istanbulDay.format(imp.createdAt))),
    invoices,
  };
}

function calendarOf(data: CalendarData, firmRef: string): PaymentCalendar {
  const { months, covered, importMonths } = data;
  const byMonth = data.movements.get(firmRef) ?? new Map<string, { paid: number; invoiced: number }>();
  const hasMovements = byMonth.size > 0;
  const series = data.balances.get(firmRef) ?? new Array<number>(importMonths.length).fill(0);
  const snapshots = importMonths.map((month, i) => ({ month, balance: series[i] }));
  /** Ayın son bakiyesi; ay içinde yükleme yoksa null */
  const endOf = (m: string) => {
    const list = snapshots.filter((s) => s.month === m);
    return list.length ? list[list.length - 1].balance : null;
  };
  /** Aydan önceki son bakiye; ay içinde birden çok yükleme varsa ayın ilki */
  const startOf = (m: string) => {
    const before = snapshots.filter((s) => s.month < m);
    if (before.length) return before[before.length - 1].balance;
    const inside = snapshots.filter((s) => s.month === m);
    return inside.length > 1 ? inside[0].balance : null;
  };

  // Para gelişi (ilk bakiye yüklemesinden itibaren): ardışık iki yüklemede bakiye düştüyse fark,
  // sonraki yüklemenin ayına "o ay gelen para" olarak yazılır. Firmalar fatura fatura değil,
  // gönderdikleri kadar öder; bu yüzden bu aylarda fatura ayı değil para geldiği ay esastır.
  // Yükleme olmayan ayda gelen para, ondan sonraki ilk yüklemenin ayına düşer.
  const seen = data.present.get(firmRef) ?? [];
  const firstIdx = seen.indexOf(true);
  const firstDataMonth = firstIdx >= 0 ? importMonths[firstIdx] : null;
  const cashByMonth = new Map<string, number>();
  let prevIdx = firstIdx;
  for (let i = firstIdx + 1; firstIdx >= 0 && i < series.length; i++) {
    if (!seen[i]) continue;
    const drop = series[prevIdx] - series[i];
    if (drop > 0.5) cashByMonth.set(importMonths[i], round2((cashByMonth.get(importMonths[i]) ?? 0) + drop));
    prevIdx = i;
  }
  /** Ayın (ya da öncesinin) bilinen son bakiyesi */
  const knownBalance = (m: string) => {
    let value: number | null = null;
    for (let i = 0; i < snapshots.length; i++) if (seen[i] && snapshots[i].month <= m) value = snapshots[i].balance;
    return value;
  };

  const openInvoices = data.invoices.get(firmRef);
  /** Ayın fatura tutarı; o ay fatura yoksa önceki son fatura ayınınki */
  const targetInvoice = (m: string): number | null => {
    if (!openInvoices) return null;
    let best: string | null = null;
    for (const key of openInvoices.keys()) if (key <= m && (best === null || key > best)) best = key;
    return best ? round2(openInvoices.get(best)!.amount) : null;
  };
  const result: PaymentMonth[] = months.map((month) => {
    const balance = endOf(month);
    if (firstDataMonth && month >= firstDataMonth && !(covered.has(month) && hasMovements)) {
      const cash = cashByMonth.get(month) ?? 0;
      const known = knownBalance(month);
      // Ölçü: o ayın faturası; o ay fatura yoksa ondan önceki son fatura ayının tutarı.
      // Gelen para bu tutarı karşıladıysa (ya da borç kapandıysa) yeşil, azsa kısmen.
      const target = targetInvoice(month);
      const status: CalendarStatus =
        cash > 0
          ? target !== null && cash < target - 0.5 && (known ?? 0) > 0.5
            ? "partial"
            : "paid"
          : known !== null && known > 0
            ? "unpaid"
            : known !== null
              ? "nodebt"
              : "none";
      return { month, status, paid: cash > 0 ? cash : null, invoiced: target, estimated: false, balance: balance ?? known, cash: true };
    }
    // DİA faturaları (fatura ayına göre): kalan yok → ödedi, tahsil edilen var → kısmen,
    // hiç tahsil yok → ödemedi. Kalan yok ama bir kısmı listeden çıktıysa (ödeme bilgisi
    // gelmedi) → "bilgi yok" (gri; ayrı mavi renk 17 Aralık'ta kaldırıldı, tutar ipucunda).
    // Tahsilat dosyasında o ay ödeme görüldüyse o geçerli.
    const inv = openInvoices?.get(month);
    if (inv && !(covered.has(month) && (byMonth.get(month)?.paid ?? 0) > 0)) {
      const status: CalendarStatus =
        inv.left > 0.005 ? (inv.paid > 0.005 ? "partial" : "unpaid") : inv.closed > 0.005 ? "none" : "paid";
      return {
        month,
        status,
        paid: inv.paid > 0 ? inv.paid : null,
        invoiced: inv.amount,
        estimated: false,
        balance,
        openLeft: inv.left,
        ...(inv.closed > 0 ? { closed: inv.closed } : {}),
      };
    }
    if (covered.has(month)) {
      const v = byMonth.get(month) ?? { paid: 0, invoiced: 0 };
      // Ödeme yoksa: fatura kesildiyse ya da ay sonu borçluysa "ödemedi". Bakiye bilinmiyorsa
      // firma tahsilat dosyalarında hiç geçmiyorsa (müşteri değildi) bilgi yok sayılır.
      const status: CalendarStatus =
        v.paid > 0
          ? "paid"
          : v.invoiced > 0 || (balance !== null && balance > 0)
            ? "unpaid"
            : balance !== null
              ? "nodebt"
              : hasMovements
                ? "unpaid"
                : "none";
      return { month, status, paid: v.paid || null, invoiced: v.invoiced || null, estimated: false, balance };
    }
    const start = startOf(month);
    if (balance === null || start === null) {
      return { month, status: "none", paid: null, invoiced: null, estimated: true, balance };
    }
    if (balance < start - 0.5) {
      return { month, status: "paid", paid: round2(start - balance), invoiced: null, estimated: true, balance };
    }
    return { month, status: balance > 0 ? "unpaid" : "nodebt", paid: null, invoiced: null, estimated: true, balance };
  });

  // İçinde bulunulan ay bitmedi: ödeme yoksa "ödemedi" değil, "bu ay" (bilgi yok)
  const last = result[result.length - 1];
  if (last.status === "unpaid") {
    last.status = "none";
    last.pending = true;
  }
  // Kısmi ödeme de ödemedir (art arda ödemedi sayılmaz)
  const known = result.filter((m) => m.status === "paid" || m.status === "partial" || m.status === "unpaid");
  let unpaidStreak = 0;
  for (let i = result.length - 1; i >= 0; i--) {
    const st = result[i].status;
    if (st === "unpaid") unpaidStreak++;
    else if (st === "none" && unpaidStreak === 0 && i === result.length - 1) continue; // bu ay henüz bitmedi
    else break;
  }
  const paidMonths = known.filter((m) => m.status === "paid" || m.status === "partial");
  const withData = result.filter((m) => m.status !== "none");
  const exact = withData.filter((m) => !m.estimated).length;
  return {
    months: result,
    summary: {
      known: known.length,
      paid: paidMonths.length,
      lastPaidMonth: paidMonths.length ? paidMonths[paidMonths.length - 1].month : null,
      partial: known.filter((m) => m.status === "partial").length,
      unpaidStreak,
      source: !withData.length ? "none" : exact === withData.length ? "movements" : exact === 0 ? "estimate" : "mixed",
    },
  };
}

export async function getPaymentCalendar(
  db: Db,
  firmRef: string,
  options: { today?: string; months?: number } = {},
): Promise<PaymentCalendar> {
  const data = await loadCalendarData(db, [firmRef], options.today ?? todayInIstanbul(), options.months ?? 12);
  return calendarOf(data, firmRef);
}

/**
 * Bütün firmaların takvimi tek seferde (Tüm firmalar tablosu ve Genel durum için).
 * Kısa biçim: s = her ay bir harf (p ödedi, k kısmen ödedi, u ödemedi, g listeden çıktı, n borcu yoktu, - bilgi yok),
 * est = tahmin olan aylar ("1"), paid = ödenen tutarlar.
 */
export async function getPaymentCalendars(db: Db, options: { today?: string; months?: number } = {}) {
  const data = await loadCalendarData(db, null, options.today ?? todayInIstanbul(), options.months ?? 12);
  const refs = new Set([...data.balances.keys(), ...data.movements.keys(), ...data.invoices.keys()]);
  const code: Record<CalendarStatus, string> = { paid: "p", partial: "k", unpaid: "u", gone: "g", nodebt: "n", none: "-" };
  const firms: Record<
    string,
    { s: string; est: string; paid: (number | null)[]; streak: number; known: number; paidCount: number; lastPaid: string | null }
  > = {};
  for (const ref of refs) {
    const c = calendarOf(data, ref);
    firms[ref] = {
      s: c.months.map((m) => code[m.status]).join(""),
      est: c.months.map((m) => (m.estimated && m.status !== "none" ? "1" : "0")).join(""),
      paid: c.months.map((m) => m.paid),
      streak: c.summary.unpaidStreak,
      known: c.summary.known,
      paidCount: c.summary.paid,
      lastPaid: c.summary.lastPaidMonth,
    };
  }
  return { months: data.months, firms };
}
