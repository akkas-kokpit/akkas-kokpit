import ExcelJS from "exceljs";

import { fromDateOnly, isValidDateString } from "./istanbul-date.js";

/**
 * KVK uzmanının Excel'deki programı: haftanın günleri yan yana, tarih satırının
 * altında o günün firmaları. Aynı düzende okunur ve yazılır.
 */
export type ProgramItem = { date: string; text: string };

const MONTHS = ["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"];
const fold = (value: string) =>
  value.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Altında bu kadar boş satır olan günün listesi bitmiştir (sayfanın altındaki notlar karışmasın) */
const MAX_GAP = 4;

function plain(cell: ExcelJS.Cell): Date | string | null {
  let value: unknown = cell.value;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    if ("result" in value) value = (value as { result?: unknown }).result;
    else if ("richText" in value) value = (value as { richText: { text: string }[] }).richText.map((part) => part.text).join("");
    else if ("text" in value) value = (value as { text: unknown }).text;
  }
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") return String(value).trim().replace(/\s+/g, " ") || null;
  return null;
}

/** "01.12.2026", "1.12.2026 SALI", "1 Aralık 2026 Salı" ya da tarih hücresi */
function dateOf(value: Date | string): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : fromDateOnly(value);
  const text = fold(value);
  const numeric = /^(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/.exec(text);
  const named = /^(\d{1,2}) ([a-z]+) (20\d{2})\b/.exec(text);
  const month = numeric ? Number(numeric[2]) : named ? MONTHS.indexOf(named[2]!) + 1 : 0;
  const match = numeric ?? named;
  if (!match || !month) return null;
  const date = `${match[3]}-${String(month).padStart(2, "0")}-${match[1]!.padStart(2, "0")}`;
  return isValidDateString(date) ? date : null;
}

export async function readProgram(buffer: Buffer): Promise<ProgramItem[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const items: ProgramItem[] = [];
  const seen = new Set<string>();
  for (const sheet of workbook.worksheets) {
    if (sheet.state !== "visible") continue;
    const columns = new Map<number, { date: string; gap: number }>();
    for (let row = 1; row <= Math.min(sheet.rowCount, 2000); row += 1) {
      for (let column = 1; column <= Math.min(sheet.columnCount, 60); column += 1) {
        const cell = sheet.getCell(row, column);
        const value = cell.isMerged && cell.master !== cell ? null : plain(cell);
        const date = value && dateOf(value);
        if (date) {
          columns.set(column, { date, gap: 0 });
          continue;
        }
        const day = columns.get(column);
        if (!day) continue;
        if (typeof value !== "string" || !/\p{L}/u.test(value)) {
          day.gap += 1;
          if (day.gap >= MAX_GAP) columns.delete(column);
          continue;
        }
        day.gap = 0;
        const text = value.slice(0, 120);
        const key = `${day.date}|${fold(text)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({ date: day.date, text });
      }
    }
  }
  return items;
}

const DAY = 86_400_000;
const DAY_WORKS = new Set(["ofis", "home ofis", "egitim", "izin"]);

export async function writeProgram(
  month: string,
  title: string,
  cells: { date: string; row: number; text: string; status: "PLANNED" | "DONE" | "MISSED" }[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  const sheet = workbook.addWorksheet(title.slice(0, 31), {
    pageSetup: {
      orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
    views: [{ showGridLines: false }],
  });
  sheet.columns = Array.from({ length: 5 }, () => ({ width: 30 }));
  const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
  const line = { style: "thin" as const, color: { argb: "FF94A3B8" } };
  const border = { top: line, bottom: line, left: line, right: line };

  const [year, index] = month.split("-").map(Number);
  const first = Date.UTC(year!, index! - 1, 1);
  const last = Date.UTC(year!, index!, 0);
  let row = 1;
  for (let monday = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY; monday <= last; monday += 7 * DAY) {
    const days = Array.from({ length: 5 }, (_, day) => new Date(monday + day * DAY));
    const dates = days.map(fromDateOnly);
    if (!dates.some((date) => date.startsWith(month))) continue;
    const week = cells.filter((cell) => dates.includes(cell.date));
    const lines = Math.max(4, ...week.map((cell) => cell.row + 2));
    days.forEach((day, column) => {
      const header = sheet.getCell(row, column + 1);
      header.value = day;
      header.numFmt = "[$-41F]d mmmm yyyy dddd";
      header.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
      header.fill = solid("FF0B3B4C");
      header.alignment = { horizontal: "center" };
      header.border = border;
      for (let item = 0; item < lines; item += 1) sheet.getCell(row + 1 + item, column + 1).border = border;
    });
    for (const item of week) {
      const cell = sheet.getCell(row + 1 + item.row, dates.indexOf(item.date) + 1);
      cell.value = item.text;
      // Ekrandaki renkler: gidildi > ofis/izin
      if (item.status === "DONE") cell.fill = solid("FFD1FAE5");
      else if (DAY_WORKS.has(fold(item.text))) cell.fill = solid("FFCFFAFE");
      if (item.status === "MISSED") cell.font = { strike: true, color: { argb: "FF64748B" } };
    }
    row += lines + 1;
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
