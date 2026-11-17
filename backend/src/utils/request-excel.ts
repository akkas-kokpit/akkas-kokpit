import ExcelJS from "exceljs";

import type { RequestListItem, RequestPerson } from "../types/request.js";

const COLORS = {
  header: "FF115E67",
  zebra: "FFF8FBFB",
  border: "FFD5DDE0",
  overdue: "FFB91C1C",
  onTime: "FF15803D",
};

const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: COLORS.border } },
  left: { style: "thin", color: { argb: COLORS.border } },
  bottom: { style: "thin", color: { argb: COLORS.border } },
  right: { style: "thin", color: { argb: COLORS.border } },
};

const STATUS_LABELS: Record<string, string> = {
  NEW: "Yeni",
  IN_PROGRESS: "İşlemde",
  DONE: "Çözüldü",
  REJECTED: "Reddedildi",
  CANCELLED: "Geri çekildi",
};

const PRIORITY_LABELS: Record<string, string> = {
  HIGH: "Yüksek",
  NORMAL: "Normal",
  LOW: "Düşük",
};

const dateTime = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function name(person: RequestPerson | null): string {
  return person ? `${person.firstName} ${person.lastName}` : "";
}

function when(value: string | null): string {
  return value ? dateTime.format(new Date(value)) : "";
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Talebin hedefe göre durumu */
function targetStatus(item: RequestListItem): string {
  if (item.status === "CANCELLED") return "";
  if (item.status === "DONE" || item.status === "REJECTED") {
    if (!item.closedAt) return "";
    return new Date(item.closedAt) <= new Date(item.dueAt) ? "Zamanında" : "Geç çözüldü";
  }
  return item.isOverdue ? "Gecikiyor" : "Süresi var";
}

/** Açılıştan kapanışa geçen süre (takvim günü, 1 ondalık); açık talepte boş */
function resolutionDays(item: RequestListItem): number | null {
  if (!item.closedAt || item.status === "CANCELLED") return null;
  const days = (new Date(item.closedAt).getTime() - new Date(item.createdAt).getTime()) / DAY_MS;
  return Math.round(days * 10) / 10;
}

function solid(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

/** Talepler listesi: tek sayfa, filtrelenebilir başlıklar, hedefi aşanlar kırmızı */
export async function buildRequestsWorkbook(items: RequestListItem[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Talepler", {
    views: [{ state: "frozen", ySplit: 1, showGridLines: false }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  sheet.columns = [
    { header: "Talep No", key: "number", width: 16 },
    { header: "Başlık", key: "title", width: 42 },
    { header: "Açıklama", key: "excerpt", width: 50 },
    { header: "Talep Eden", key: "requester", width: 22 },
    { header: "Unvan / Şirket", key: "subtitle", width: 30 },
    { header: "Atanan", key: "assignee", width: 22 },
    { header: "Aciliyet", key: "priority", width: 11 },
    { header: "Durum", key: "status", width: 17 },
    { header: "Oluşturma", key: "createdAt", width: 18 },
    { header: "Hedef Tarih", key: "dueAt", width: 18 },
    { header: "Kapanış", key: "closedAt", width: 18 },
    { header: "Hedef Durumu", key: "target", width: 15 },
    { header: "Çözüm Süresi (gün)", key: "days", width: 12 },
    { header: "Yanıt", key: "comments", width: 8 },
    { header: "Ek", key: "attachments", width: 6 },
  ];

  for (const item of items) {
    sheet.addRow({
      number: item.number,
      title: item.title,
      excerpt: item.excerpt,
      requester: name(item.requester),
      subtitle: item.requester.subtitle ?? "",
      assignee: name(item.assignee) || "Atanmadı",
      priority: PRIORITY_LABELS[item.priority],
      status: STATUS_LABELS[item.status],
      createdAt: when(item.createdAt),
      dueAt: when(item.dueAt),
      closedAt: when(item.closedAt),
      target: targetStatus(item),
      days: resolutionDays(item),
      comments: item.commentCount,
      attachments: item.attachmentCount,
    });
  }

  const header = sheet.getRow(1);
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = solid(COLORS.header);
    cell.border = BORDER;
    cell.alignment = { vertical: "middle", indent: 1 };
  });

  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const target = row.getCell("target").value;
    const late = target === "Gecikiyor" || target === "Geç çözüldü";
    row.eachCell({ includeEmpty: true }, (cell) => {
      if (number % 2 === 1) cell.fill = solid(COLORS.zebra);
      cell.border = BORDER;
      cell.alignment = { vertical: "top", wrapText: true };
      cell.font = { size: 10 };
    });
    if (late) {
      row.getCell("target").font = { size: 10, bold: true, color: { argb: COLORS.overdue } };
    } else if (target === "Zamanında") {
      row.getCell("target").font = { size: 10, bold: true, color: { argb: COLORS.onTime } };
    }
    row.getCell("days").numFmt = "0.0";
  });

  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columns.length } };

  addSummarySheet(workbook, items);

  const data = await workbook.xlsx.writeBuffer();
  return Buffer.from(data as ArrayBuffer);
}

/** Özet: zamanında çözülme oranı, gecikenler, ortalama çözüm süresi */
function addSummarySheet(workbook: ExcelJS.Workbook, items: RequestListItem[]): void {
  const sheet = workbook.addWorksheet("Özet", { views: [{ showGridLines: false }] });
  sheet.columns = [
    { key: "label", width: 38 },
    { key: "value", width: 16 },
  ];

  const closed = items.filter((item) => item.status === "DONE" || item.status === "REJECTED");
  const onTime = closed.filter((item) => targetStatus(item) === "Zamanında").length;
  const open = items.filter((item) => item.status === "NEW" || item.status === "IN_PROGRESS");
  const days = closed
    .map(resolutionDays)
    .filter((value): value is number => value !== null);
  const average = days.length > 0 ? days.reduce((sum, value) => sum + value, 0) / days.length : null;

  const title = sheet.addRow(["Talepler özeti"]);
  title.font = { bold: true, size: 14 };
  sheet.addRow([`Oluşturma: ${dateTime.format(new Date())} · ${items.length} talep`]).font = {
    size: 10,
    color: { argb: "FF6B7780" },
  };
  sheet.addRow([]);

  const rows: [string, string | number][] = [
    ["Toplam talep", items.length],
    ["Açık (yeni + işlemde)", open.length],
    ["Açık ve hedef süresi geçmiş", open.filter((item) => item.isOverdue).length],
    ["Sonuçlanan (çözüldü + reddedildi)", closed.length],
    ["Zamanında sonuçlanan", onTime],
    ["Geç sonuçlanan", closed.length - onTime],
    [
      "Zamanında sonuçlanma oranı",
      closed.length > 0 ? `%${Math.round((onTime / closed.length) * 100)}` : "—",
    ],
    [
      "Ortalama çözüm süresi (takvim günü)",
      average === null ? "—" : Math.round(average * 10) / 10,
    ],
    ["Geri çekilen", items.filter((item) => item.status === "CANCELLED").length],
  ];

  for (const [label, value] of rows) {
    const row = sheet.addRow([label, value]);
    row.getCell(1).font = { size: 11 };
    row.getCell(2).font = { size: 11, bold: true };
    row.getCell(2).alignment = { horizontal: "right" };
    row.eachCell((cell) => {
      cell.border = { bottom: { style: "thin", color: { argb: COLORS.border } } };
    });
  }

  sheet.addRow([]);
  sheet.addRow([
    "Hedef süreler: Yüksek 1, Normal 3, Düşük 7 iş günü (hafta sonu ve resmi tatiller hariç).",
  ]).font = { size: 10, italic: true, color: { argb: "FF6B7780" } };
}
