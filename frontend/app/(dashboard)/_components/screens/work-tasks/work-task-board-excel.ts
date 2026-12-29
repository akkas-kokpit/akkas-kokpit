import { saveBlob } from "@/app/(dashboard)/_components/visitors/visitor-day-data";
import { TASK_PRIORITY_LABELS, TASK_STATUS_LABELS } from "@/lib/projects";
import { personName } from "@/lib/requests";
import type { WorkTaskBoardColumn, WorkTaskBoardTask } from "@/lib/work-tasks";

// ---------------------------------------------------------------
// Görev Dashboard (Excel). Ekranda o an görünenler:
// 1. sayfa "Görevler": süzgeçlerden geçen her görev bir satır.
// 2. sayfa "Kişi özeti": ekrandaki her kişinin açık / geciken / seçilen
//    ayda tamamlanan sayıları (ekip ve ay süzgecine göre).
// ---------------------------------------------------------------

const C = {
  navy: "FF0B3F4C",
  zebra: "FFF5F9FA",
  line: "FFD3DEE2",
  muted: "FF5B6B70",
  white: "FFFFFFFF",
  red: "FFB91C1C",
  redSoft: "FFFEE2E2",
};

type Column = { header: string; width: number };

const TASK_COLUMNS: Column[] = [
  { header: "Kişi", width: 22 },
  { header: "Ekip", width: 18 },
  { header: "Kod", width: 9 },
  { header: "Görev", width: 48 },
  { header: "Durum", width: 14 },
  { header: "Öncelik", width: 10 },
  { header: "Son tarih", width: 12 },
  { header: "Gecikti", width: 9 },
  { header: "Atayan", width: 22 },
  { header: "Açılış", width: 12 },
  { header: "Kapanış", width: 12 },
  { header: "Yazılım talebi", width: 16 },
];
/** "Gecikti" sütunu (1'den başlar): gecikenler kırmızı */
const OVERDUE_COLUMN = 8;

const SUMMARY_COLUMNS: Column[] = [
  { header: "Kişi", width: 24 },
  { header: "Ekip", width: 20 },
  { header: "Açık", width: 9 },
  { header: "Yapılacak", width: 11 },
  { header: "Devam eden", width: 12 },
  { header: "İncelemede", width: 12 },
  { header: "Geciken", width: 10 },
  { header: "Tamamlanan (ay)", width: 16 },
  { header: "İptal (ay)", width: 11 },
];

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Europe/Istanbul",
});

/** "2026-12-15" (gün) ya da ISO zaman → "15.12.2026" */
function formatDate(value: string | null): string {
  if (!value) return "";
  return dateFmt.format(new Date(value.length === 10 ? `${value}T12:00:00+03:00` : value));
}

type ExcelSheet = import("exceljs").Worksheet;

function addHeader(sheet: ExcelSheet, columns: Column[], title: string, subtitle: string) {
  sheet.columns = columns.map((column) => ({ width: column.width }));

  const titleCell = sheet.getCell("A1");
  titleCell.value = title;
  titleCell.font = { bold: true, size: 14, color: { argb: C.navy } };
  const sub = sheet.getCell("A2");
  sub.value = subtitle;
  sub.font = { size: 9, color: { argb: C.muted } };

  const head = sheet.getRow(3);
  head.values = columns.map((column) => column.header);
  head.height = 20;
  head.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: C.white } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.navy } };
    cell.alignment = { vertical: "middle" };
  });
}

function styleRow(row: import("exceljs").Row, index: number) {
  row.alignment = { vertical: "top", wrapText: true };
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.border = { bottom: { style: "thin", color: { argb: C.line } } };
    if (index % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.zebra } };
  });
}

function lastColumn(count: number): string {
  return String.fromCharCode(64 + count);
}

/**
 * Panoda görünenleri Excel (.xlsx) olarak indirir.
 * @param columns Ekrandaki sütunlar ve süzgeçten geçen görevleri (ekrandaki sırayla)
 * @param filterText Dosyanın ikinci satırına yazılan süzgeç özeti
 */
export async function downloadWorkTaskBoardExcel(
  columns: { column: WorkTaskBoardColumn; tasks: WorkTaskBoardTask[] }[],
  title: string,
  filterText: string,
) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  workbook.created = new Date();

  const sheetOptions = {
    views: [{ state: "frozen" as const, ySplit: 3, showGridLines: false }],
    pageSetup: {
      orientation: "landscape" as const,
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  };

  // 1. Görevler
  const taskCount = columns.reduce((sum, item) => sum + item.tasks.length, 0);
  const tasks = workbook.addWorksheet("Görevler", sheetOptions);
  addHeader(tasks, TASK_COLUMNS, title, `${filterText} · ${taskCount} görev`);

  let index = 0;
  for (const { column, tasks: items } of columns) {
    for (const task of items) {
      const row = tasks.addRow([
        personName(column.person),
        column.teams.join(", "),
        task.code,
        task.title,
        TASK_STATUS_LABELS[task.status],
        TASK_PRIORITY_LABELS[task.priority],
        formatDate(task.dueDate),
        task.isOverdue ? "Evet" : "",
        personName(task.createdBy),
        formatDate(task.createdAt),
        formatDate(task.closedAt),
        task.request?.number ?? "",
      ]);
      styleRow(row, index++);
      if (task.isOverdue) {
        const cell = row.getCell(OVERDUE_COLUMN);
        cell.font = { bold: true, color: { argb: C.red } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.redSoft } };
      }
    }
  }
  if (taskCount > 0) {
    tasks.autoFilter = { from: "A3", to: `${lastColumn(TASK_COLUMNS.length)}${tasks.rowCount}` };
  }

  // 2. Kişi özeti
  const summary = workbook.addWorksheet("Kişi özeti", sheetOptions);
  addHeader(summary, SUMMARY_COLUMNS, title, `${filterText} · ${columns.length} kişi`);
  columns.forEach(({ column }, i) => {
    const { counts } = column;
    const row = summary.addRow([
      personName(column.person),
      column.teams.join(", "),
      counts.open,
      counts.todo,
      counts.inProgress,
      counts.inReview,
      counts.overdue,
      counts.done,
      counts.cancelled,
    ]);
    styleRow(row, i);
    if (counts.overdue > 0) row.getCell(7).font = { bold: true, color: { argb: C.red } };
  });
  if (columns.length > 0) {
    const total = summary.addRow([
      "Toplam",
      "",
      ...[3, 4, 5, 6, 7, 8, 9].map((col) => {
        const letter = lastColumn(col);
        return { formula: `SUM(${letter}4:${letter}${columns.length + 3})` };
      }),
    ]);
    total.font = { bold: true };
    total.eachCell((cell) => {
      cell.border = { top: { style: "thin", color: { argb: C.navy } } };
    });
    summary.autoFilter = { from: "A3", to: `${lastColumn(SUMMARY_COLUMNS.length)}${columns.length + 3}` };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  saveBlob(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${title}.xlsx`,
  );
}
