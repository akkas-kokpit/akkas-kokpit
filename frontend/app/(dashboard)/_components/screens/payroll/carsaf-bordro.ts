// Çarşaf bordro (Excel): ayın bütün bordroları, her kişi bir satır, bütün
// kalemler yan yana. Bankaya gitmez; firmada saklanır, denetimde bakılır.
// Her SGK işyeri (şube) ayrı sayfada; başlıkta işveren bilgileri, altta
// toplam ve imza yerleri. A3 yatay, tek sayfa genişliğinde yazdırılır.

import type { Workbook, Worksheet } from "exceljs";

import { MONTH_NAMES, personName, type SlipDetail } from "@/lib/payroll";

import { formatSgkWorkplaceNo } from "./workplace-panel";

type Slip = SlipDetail["slip"];

type Column = {
  group: string;
  label: string;
  width: number;
  kind: "text" | "number" | "money";
  value: (d: SlipDetail, index: number) => string | number | null;
  /** Hep görünür; değilse sayfada tutarı olan kimse yoksa sütun çıkar */
  always?: boolean;
  /** Toplam satırında topla */
  sum?: boolean;
};

const n = (value: string | null | undefined) => (value ? Number(value) : 0);
const field = (key: keyof Slip) => (d: SlipDetail) => n(d.slip[key] as string);
const trDay = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const pad = (value: number) => String(value).padStart(2, "0");

const garnishmentTotal = (d: SlipDetail) => (d.garnishments ?? []).reduce((total, item) => total + Number(item.amount), 0);

const money = (group: string, label: string, key: keyof Slip, always = false): Column => ({
  group,
  label,
  width: 13,
  kind: "money",
  value: field(key),
  always,
  sum: true,
});

export const CARSAF_COLUMNS: Column[] = [
  { group: "PERSONEL", label: "Sıra", width: 5, kind: "number", value: (_d, i) => i + 1, always: true },
  { group: "PERSONEL", label: "Sicil No", width: 10, kind: "text", value: (d) => d.slip.person.sicilNo, always: true },
  { group: "PERSONEL", label: "T.C. Kimlik No", width: 13, kind: "text", value: (d) => d.identity?.tcNo ?? "", always: true },
  { group: "PERSONEL", label: "Adı Soyadı", width: 24, kind: "text", value: (d) => personName(d.slip.person), always: true },
  { group: "PERSONEL", label: "Görevi", width: 18, kind: "text", value: (d) => d.identity?.jobTitle ?? d.slip.person.jobTitle ?? "", always: true },
  { group: "PERSONEL", label: "İşe Giriş", width: 11, kind: "text", value: (d) => trDay(d.slip.person.startDate), always: true },
  { group: "PERSONEL", label: "Sigorta", width: 9, kind: "text", value: (d) => (d.slip.sgdp ? "Emekli (SGDP)" : d.slip.trainee ? "Çırak/Stajyer (3308)" : "Normal"), always: true },
  { group: "PERSONEL", label: "Gün", width: 6, kind: "number", value: (d) => d.slip.premiumDays, always: true, sum: true },
  { group: "PERSONEL", label: "Aylık Ücret", width: 13, kind: "money", value: field("monthlyGross"), always: true },

  money("KAZANÇLAR", "Esas Ücret", "baseSalary", true),
  money("KAZANÇLAR", "Fazla Mesai 1", "overtimePay", true),
  money("KAZANÇLAR", "Fazla Mesai 2", "overtime2Pay"),
  money("KAZANÇLAR", "Gece Mesaisi", "nightWorkPay"),
  money("KAZANÇLAR", "Hafta Tatili", "weekendPay"),
  money("KAZANÇLAR", "Resmi Tatil", "holidayPay"),
  money("KAZANÇLAR", "Rapor (İşveren)", "employerSickPay"),
  money("KAZANÇLAR", "Ek Kazanç / Kesinti (Brüt)", "grossAdjustments", true),
  { ...money("KAZANÇLAR", "Geç Kalma Kesintisi", "lateDeduction"), value: (d) => -n(d.slip.lateDeduction) },
  money("KAZANÇLAR", "BRÜT TOPLAM", "grossEarnings", true),

  money("SGK", "SGK Matrahı", "sgkBase", true),
  money("SGK", "SGK / SGDP İşçi", "employeeSgk", true),
  money("SGK", "İşsizlik İşçi %1", "employeeUnemployment", true),

  money("VERGİ", "Engelli İndirimi", "disabilityDeduction"),
  money("VERGİ", "GV Matrahı", "incomeTaxBase", true),
  money("VERGİ", "Kümülatif GV Matrahı", "cumulativeTaxBaseAfter", true),
  money("VERGİ", "Hesaplanan GV", "incomeTaxCalculated", true),
  money("VERGİ", "Asgari Ücret GV İstisnası", "minimumWageIncomeTaxExemption", true),
  money("VERGİ", "Ödenecek GV", "incomeTaxPayable", true),
  money("VERGİ", "Hesaplanan DV", "stampTaxCalculated", true),
  money("VERGİ", "Asgari Ücret DV İstisnası", "minimumWageStampExemption", true),
  money("VERGİ", "Ödenecek DV", "stampTaxPayable", true),

  money("NET ÖDEME", "BES", "besDeduction"),
  money("NET ÖDEME", "Net Ücret", "netPay", true),
  money("NET ÖDEME", "Vergisiz Ek Ödeme", "netEarnings"),
  {
    group: "NET ÖDEME",
    label: "Avans / Diğer Kesinti",
    width: 13,
    kind: "money",
    value: (d) => n(d.slip.netDeductions) - garnishmentTotal(d),
    always: true,
    sum: true,
  },
  { group: "NET ÖDEME", label: "İcra / Nafaka", width: 13, kind: "money", value: garnishmentTotal, sum: true },
  money("NET ÖDEME", "ÖDENECEK", "payable", true),

  money("İŞVEREN", "SGK / SGDP İşveren", "employerSgk", true),
  money("İŞVEREN", "İşsizlik İşveren", "employerUnemployment", true),
  { ...money("İŞVEREN", "Hazine İndirimi", "treasuryDiscount", true), value: (d) => -n(d.slip.treasuryDiscount) },
  { ...money("İŞVEREN", "Teşvik İndirimi", "incentiveDiscount"), value: (d) => -n(d.slip.incentiveDiscount ?? "0") },
  money("İŞVEREN", "Toplam Maliyet", "employerCost", true),

  { group: "", label: "İmza", width: 14, kind: "text", value: () => "", always: true },
];

/** Sayfada gösterilecek sütunlar: hep görünenler + tutarı olan isteğe bağlılar */
export function visibleColumns(details: SlipDetail[]) {
  return CARSAF_COLUMNS.filter(
    (col) => col.always || details.some((d, i) => Math.abs(Number(col.value(d, i)) || 0) >= 0.005),
  );
}

const THIN = { style: "thin" as const, color: { argb: "FF666666" } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const SHADE = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFE9E9E9" } };
const MONEY_FMT = "#,##0.00;[Red]-#,##0.00";

/** Excel sayfa adı: en fazla 31 karakter, : \ / ? * [ ] olmadan, benzersiz */
function sheetName(raw: string, used: Set<string>) {
  const base = raw.replace(/[:\\/?*[\]]/g, " ").trim().slice(0, 28) || "Bordro";
  let name = base;
  for (let i = 2; used.has(name.toLocaleLowerCase("tr")); i += 1) name = `${base.slice(0, 26)} ${i}`;
  used.add(name.toLocaleLowerCase("tr"));
  return name;
}

function fillSheet(sheet: Worksheet, details: SlipDetail[], printedAt: string) {
  const first = details[0];
  const { year, month } = first.period;
  const employer = first.employer;
  const cols = visibleColumns(details);
  const lastCol = cols.length;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  sheet.columns = cols.map((col) => ({ width: col.width }));

  // Başlık: solda işveren, sağda belge adı ve dönem
  const name = employer?.tradeName ?? employer?.companyName ?? "İşveren bilgileri girilmedi (Bordrolama › İşyeri bilgileri)";
  const left: Array<[string, string]> = [
    ["", name],
    ["Şube (SGK işyeri)", employer?.branchName ?? "—"],
    ["Adres", employer?.address ?? "—"],
    ["SGK işyeri sicil no", employer?.sgkWorkplaceNo ? formatSgkWorkplaceNo(employer.sgkWorkplaceNo) : "—"],
    ["Vergi dairesi / no", employer?.taxOffice || employer?.taxNumber ? `${employer?.taxOffice ?? "—"} / ${employer?.taxNumber ?? "—"}` : "—"],
  ];
  const right = [
    "ÜCRET BORDROSU",
    `Dönem: ${MONTH_NAMES[month - 1]} ${year}  (01.${pad(month)}.${year} – ${lastDay}.${pad(month)}.${year})`,
    `Ödeme tarihi: ${trDay(first.period.paymentDate) || "—"}`,
    `${details.length} kişi`,
    "",
  ];
  const splitAt = Math.max(4, Math.floor(lastCol * 0.6));
  left.forEach(([label, value], i) => {
    const row = sheet.getRow(i + 1);
    row.getCell(1).value = label ? `${label}: ${value}` : value;
    row.getCell(1).font = i === 0 ? { bold: true, size: 13 } : { size: 10 };
    sheet.mergeCells(i + 1, 1, i + 1, splitAt);
    row.getCell(splitAt + 1).value = right[i];
    row.getCell(splitAt + 1).font = i === 0 ? { bold: true, size: 14 } : { size: 10 };
    row.getCell(splitAt + 1).alignment = { horizontal: "right" };
    sheet.mergeCells(i + 1, splitAt + 1, i + 1, lastCol);
  });

  // Grup başlığı (birleşik) ve sütun başlıkları
  const groupRow = left.length + 2;
  const headRow = groupRow + 1;
  let start = 1;
  cols.forEach((col, i) => {
    const next = cols[i + 1];
    if (!next || next.group !== col.group) {
      const cell = sheet.getRow(groupRow).getCell(start);
      cell.value = col.group;
      if (i + 1 > start) sheet.mergeCells(groupRow, start, groupRow, i + 1);
      start = i + 2;
    }
  });
  sheet.getRow(groupRow).eachCell({ includeEmpty: true }, (cell, colNumber) => {
    if (colNumber > lastCol) return;
    cell.font = { bold: true, size: 9 };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.fill = SHADE;
    cell.border = BORDER;
  });
  const head = sheet.getRow(headRow);
  cols.forEach((col, i) => {
    const cell = head.getCell(i + 1);
    cell.value = col.label;
    cell.font = { bold: true, size: 9 };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.fill = SHADE;
    cell.border = BORDER;
  });
  head.height = 32;

  // Satırlar
  details.forEach((detail, index) => {
    const row = sheet.getRow(headRow + 1 + index);
    cols.forEach((col, i) => {
      const cell = row.getCell(i + 1);
      const value = col.value(detail, index);
      cell.value = col.kind === "text" ? String(value ?? "") : Number(value ?? 0);
      if (col.kind === "money") cell.numFmt = MONEY_FMT;
      if (col.kind === "text") cell.numFmt = "@";
      cell.border = BORDER;
      cell.font = { size: 9, bold: col.label === "ÖDENECEK" || col.label === "BRÜT TOPLAM" };
      cell.alignment = { vertical: "middle", horizontal: col.kind === "text" ? "left" : "right" };
    });
    row.height = 22;
  });

  // Toplam satırı (formüllü; açılışta hesaplı değer de yazılı)
  const firstData = headRow + 1;
  const lastData = headRow + details.length;
  const totalRow = sheet.getRow(lastData + 1);
  cols.forEach((col, i) => {
    const cell = totalRow.getCell(i + 1);
    if (col.label === "Adı Soyadı") cell.value = "GENEL TOPLAM";
    else if (col.sum) {
      const letter = sheet.getColumn(i + 1).letter;
      const result = details.reduce((total, d, k) => total + (Number(col.value(d, k)) || 0), 0);
      cell.value = { formula: `SUM(${letter}${firstData}:${letter}${lastData})`, result: Math.round(result * 100) / 100 };
      if (col.kind === "money") cell.numFmt = MONEY_FMT;
    }
    cell.font = { bold: true, size: 9 };
    cell.fill = SHADE;
    cell.border = BORDER;
    cell.alignment = { horizontal: col.kind === "text" ? "left" : "right" };
  });

  // İmza yerleri
  const signRow = lastData + 4;
  const third = Math.max(1, Math.floor(lastCol / 3));
  (["Düzenleyen", "Kontrol eden", "İşveren / vekili (kaşe – imza)"] as const).forEach((label, i) => {
    const from = i * third + 1;
    const to = i === 2 ? lastCol : (i + 1) * third;
    const cell = sheet.getRow(signRow).getCell(from);
    cell.value = label;
    cell.font = { bold: true, size: 10 };
    cell.alignment = { horizontal: "center" };
    cell.border = { top: { style: "thin", color: { argb: "FF111111" } } };
    if (to > from) sheet.mergeCells(signRow, from, signRow, to);
  });
  sheet.getRow(signRow + 2).getCell(1).value = `Akkaş Kokpit · Düzenlenme: ${printedAt}`;
  sheet.getRow(signRow + 2).getCell(1).font = { size: 8, color: { argb: "FF666666" } };

  sheet.views = [{ state: "frozen", xSplit: 4, ySplit: headRow }];
  sheet.pageSetup = {
    // A3 (Excel kodu 8; exceljs tip listesinde yok)
    paperSize: 8 as unknown as NonNullable<Worksheet["pageSetup"]["paperSize"]>,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    printTitlesRow: `${groupRow}:${headRow}`,
  };
  sheet.headerFooter = { oddFooter: "&L&8Ücret bordrosu&R&8Sayfa &P / &N" };
}

/** Bir ayın çarşaf bordrosu: her firma ayrı sayfada, sicile göre sıralı */
export async function buildCarsafWorkbook(details: SlipDetail[]): Promise<Workbook> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  const groups = new Map<string, SlipDetail[]>();
  // SGK sicili şubeye göre verilir: her SGK işyeri (şube) ayrı sayfa
  for (const detail of [...details].sort((a, b) => a.slip.person.sicilNo.localeCompare(b.slip.person.sicilNo))) {
    const key = detail.employer?.workplaceKey ?? "";
    groups.set(key, [...(groups.get(key) ?? []), detail]);
  }
  const printedAt = new Date().toLocaleString("tr-TR");
  const used = new Set<string>();
  const label = (rows: SlipDetail[]) => rows[0].employer?.branchName ?? rows[0].employer?.companyName ?? "";
  // Şubeler adına göre; SGK işyeri ve firması belli olmayanlar en sonda
  const ordered = [...groups.values()].sort((a, b) => {
    const [x, y] = [label(a), label(b)];
    return x === "" ? 1 : y === "" ? -1 : x.localeCompare(y, "tr");
  });
  for (const rows of ordered) {
    const sheet = workbook.addWorksheet(sheetName(label(rows) || "Şubesi belli olmayan", used));
    fillSheet(sheet, rows, printedAt);
  }
  return workbook;
}

export async function downloadCarsafExcel(details: SlipDetail[]) {
  if (details.length === 0) return;
  const { year, month } = details[0].period;
  const workbook = await buildCarsafWorkbook(details);
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `carsaf-bordro-${year}-${pad(month)}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}
