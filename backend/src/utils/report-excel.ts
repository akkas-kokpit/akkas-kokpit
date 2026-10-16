import ExcelJS from "exceljs";

import type {
  ActivityItem,
  CancelledItem,
  DailyVehicleReport,
  UsageSegment,
  VehicleUsageRow,
  WeeklyVehicleReport,
} from "../types/report.js";
import {
  END_REASON_LABELS,
  KIND_LABELS,
  USAGE_LABELS,
  fullName,
} from "./assignment-labels.js";
import { formatIstanbulDateTime, istanbulDayStart } from "./istanbul-date.js";

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF1F1F23" },
};

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
});

const dayFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  weekday: "short",
});

function dateTime(value: string | null): string {
  return value ? formatIstanbulDateTime(new Date(value)) : "Süresiz";
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Gün içindeki dönem: "13:00–18:00", "08:00–24:00", gün boyuysa "tüm gün" */
function rangeInDay(segment: UsageSegment, date: string): string {
  const dayStart = istanbulDayStart(date).getTime();
  const dayEnd = dayStart + DAY_MS;
  const from = Math.max(Date.parse(segment.from), dayStart);
  const to = Math.min(Date.parse(segment.to), dayEnd);

  if (from === dayStart && to === dayEnd) return "tüm gün";

  const start =
    from === dayStart ? "00:00" : timeFormatter.format(new Date(from));
  const end = to === dayEnd ? "24:00" : timeFormatter.format(new Date(to));
  return `${start}–${end}`;
}

function holdersOf(
  segments: UsageSegment[],
  date: string,
  separator: string,
): string {
  return segments
    .map((s) => `${fullName(s.user)} ${rangeInDay(s, date)}`)
    .join(separator);
}

function hours(minutes: number): number {
  return Math.round((minutes / 60) * 10) / 10;
}

function addSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: { header: string; key: string; width: number }[],
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name, {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.columns = columns;

  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = HEADER_FILL;
  header.alignment = { vertical: "middle" };
  header.height = 22;

  return sheet;
}

function statusOf(segment: UsageSegment): string {
  if (segment.isOngoing) return "Devam ediyor";
  if (segment.isPlanned) return "Planlandı";
  return segment.endReason ? END_REASON_LABELS[segment.endReason] : "Bitti";
}

function addUsageSheet(workbook: ExcelJS.Workbook, rows: VehicleUsageRow[]) {
  const sheet = addSheet(workbook, "Kullanım", [
    { header: "Plaka", key: "plate", width: 14 },
    { header: "Model", key: "model", width: 20 },
    { header: "Araç türü", key: "usage", width: 12 },
    { header: "Kişi", key: "user", width: 22 },
    { header: "Atama", key: "kind", width: 10 },
    { header: "Teslim", key: "start", width: 14 },
    { header: "İade", key: "end", width: 14 },
    { header: "Kullanım (saat)", key: "hours", width: 15 },
    { header: "Durum", key: "status", width: 24 },
    { header: "Bitiren", key: "endedBy", width: 20 },
    { header: "Asıl sahibi", key: "owner", width: 20 },
    { header: "Not", key: "note", width: 36 },
  ]);

  for (const row of rows) {
    for (const segment of row.segments) {
      sheet.addRow({
        plate: row.vehicle.plate,
        model: row.vehicle.brandModel,
        usage: row.vehicle.usageType
          ? USAGE_LABELS[row.vehicle.usageType]
          : "Belirlenmedi",
        user: fullName(segment.user),
        kind: KIND_LABELS[segment.kind],
        start: dateTime(segment.startedAt),
        end: dateTime(segment.endedAt),
        hours: hours(segment.usedMinutes),
        status: statusOf(segment),
        endedBy: segment.endedBy ? fullName(segment.endedBy) : "",
        owner: segment.owner ? fullName(segment.owner) : "",
        note: segment.note ?? "",
      });
    }
  }
}

function addCancelledSheet(workbook: ExcelJS.Workbook, items: CancelledItem[]) {
  const sheet = addSheet(workbook, "İptaller", [
    { header: "Plaka", key: "plate", width: 14 },
    { header: "Kişi", key: "user", width: 22 },
    { header: "Atama", key: "kind", width: 10 },
    { header: "Planlanan teslim", key: "start", width: 16 },
    { header: "Planlanan iade", key: "end", width: 16 },
    { header: "İptal zamanı", key: "cancelledAt", width: 16 },
    { header: "İptal eden", key: "cancelledBy", width: 20 },
    { header: "Sebep", key: "reason", width: 36 },
  ]);

  for (const item of items) {
    sheet.addRow({
      plate: item.vehicle.plate,
      user: fullName(item.user),
      kind: KIND_LABELS[item.kind],
      start: dateTime(item.startedAt),
      end: dateTime(item.endedAt),
      cancelledAt: dateTime(item.cancelledAt),
      cancelledBy: item.cancelledBy ? fullName(item.cancelledBy) : "",
      reason: item.reason ?? "",
    });
  }
}

function addActivitySheet(workbook: ExcelJS.Workbook, items: ActivityItem[]) {
  const sheet = addSheet(workbook, "İşlemler", [
    { header: "Zaman", key: "at", width: 14 },
    { header: "İşlemi yapan", key: "actor", width: 20 },
    { header: "Plaka", key: "plate", width: 14 },
    { header: "Kişi", key: "user", width: 22 },
    { header: "İşlem", key: "description", width: 60 },
  ]);

  for (const item of items) {
    sheet.addRow({
      at: dateTime(item.at),
      actor: fullName(item.actor),
      plate: item.vehicle.plate,
      user: fullName(item.user),
      description: item.description,
    });
  }
}

async function toBuffer(workbook: ExcelJS.Workbook): Promise<Buffer> {
  const data = await workbook.xlsx.writeBuffer();
  return Buffer.from(data as ArrayBuffer);
}

function newWorkbook(): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  workbook.created = new Date();
  return workbook;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFBFBFBF" } },
  left: { style: "thin", color: { argb: "FFBFBFBF" } },
  bottom: { style: "thin", color: { argb: "FFBFBFBF" } },
  right: { style: "thin", color: { argb: "FFBFBFBF" } },
};

const longDateFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
  year: "numeric",
  weekday: "long",
});

/** Gün içinde 00:00 ve 24:00 sınırları; "Tüm gün" ise tamamı */
function clockLabel(
  from: number,
  to: number,
  dayStart: number,
  dayEnd: number,
): string {
  if (from <= dayStart && to >= dayEnd) return "Tüm gün";
  const start =
    from <= dayStart ? "00:00" : timeFormatter.format(new Date(from));
  const end = to >= dayEnd ? "24:00" : timeFormatter.format(new Date(to));
  return `${start} – ${end}`;
}

/** Mesai saatleri: boşta kalan süreler bu aralıkta gösterilir */
const WORK_START_HOUR = 8;
const WORK_END_HOUR = 18;
/** Bundan kısa boşluklar "BOŞTA" satırı olarak yazılmaz */
const MIN_FREE_MS = 15 * 60 * 1000;

type TimelineItem =
  | { kind: "use"; segment: UsageSegment; label: string }
  | { kind: "free"; label: string };

/**
 * Aracın gün içindeki akışı: kullanım dönemleri ve aralarda / sonrasında
 * mesai içinde boşta kaldığı süreler, saat sırasıyla.
 */
function dayTimeline(segments: UsageSegment[], date: string): TimelineItem[] {
  const dayStart = istanbulDayStart(date).getTime();
  const dayEnd = dayStart + DAY_MS;
  const workStart = dayStart + WORK_START_HOUR * 60 * 60 * 1000;
  const workEnd = dayStart + WORK_END_HOUR * 60 * 60 * 1000;

  const items: TimelineItem[] = [];

  const addFree = (from: number, to: number) => {
    const start = Math.max(from, workStart);
    const end = Math.min(to, workEnd);
    if (end - start >= MIN_FREE_MS) {
      items.push({
        kind: "free",
        label: clockLabel(start, end, dayStart, dayEnd),
      });
    }
  };

  const sorted = [...segments].sort(
    (a, b) => Date.parse(a.from) - Date.parse(b.from),
  );
  let cursor = dayStart;

  for (const segment of sorted) {
    const from = Math.max(Date.parse(segment.from), dayStart);
    const to = Math.min(Date.parse(segment.to), dayEnd);
    addFree(cursor, from);
    items.push({
      kind: "use",
      segment,
      label: clockLabel(from, to, dayStart, dayEnd),
    });
    cursor = Math.max(cursor, to);
  }
  addFree(cursor, dayEnd);

  return items;
}

/**
 * Günün araç durumu, ofiste tutulan Excel ile aynı düzende:
 * ARAÇ | KİŞİ | SAAT | AÇIKLAMA (BÖLGE). Kullanılmayan araçlar ve araçların
 * gün içinde boşta kaldığı saatler (mesai içinde) "BOŞTA" olarak yazılır.
 */
function addDailyStatusSheet(
  workbook: ExcelJS.Workbook,
  report: DailyVehicleReport,
) {
  const sheet = workbook.addWorksheet("Günlük araç durumu", {
    views: [{ state: "frozen", ySplit: 2 }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  sheet.columns = [
    { key: "vehicle", width: 32 },
    { key: "user", width: 26 },
    { key: "time", width: 20 },
    { key: "description", width: 60 },
  ];

  // 1. satır: başlık
  sheet.mergeCells("A1:D1");
  const title = sheet.getCell("A1");
  title.value = `GÜNLÜK ARAÇ DURUMU – ${longDateFormatter
    .format(new Date(`${report.date}T12:00:00Z`))
    .toLocaleUpperCase("tr-TR")}`;
  title.font = { bold: true, size: 13 };
  title.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 26;

  // 2. satır: sütun başlıkları
  const header = sheet.getRow(2);
  header.values = ["ARAÇ", "KİŞİ", "SAAT", "AÇIKLAMA (BÖLGE)"];
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.alignment = { horizontal: "center", vertical: "middle" };
  header.height = 22;
  header.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.border = THIN_BORDER;
  });

  type Line = {
    vehicle: DailyVehicleReport["unusedVehicles"][number];
    segments: UsageSegment[];
  };

  const lines: Line[] = [
    ...report.vehicles.map((row) => ({
      vehicle: row.vehicle,
      segments: row.segments,
    })),
    ...report.unusedVehicles.map((vehicle) => ({ vehicle, segments: [] })),
  ];

  const groups = [
    { title: "DEĞİŞKEN ARAÇLAR", usage: "POOL" },
    { title: "SABİT ARAÇLAR", usage: "FIXED" },
    { title: "TÜRÜ BELİRLENMEMİŞ ARAÇLAR", usage: null },
  ] as const;

  for (const group of groups) {
    const groupLines = lines
      .filter((line) => line.vehicle.usageType === group.usage)
      .sort((a, b) => a.vehicle.plate.localeCompare(b.vehicle.plate, "tr"));

    if (groupLines.length === 0) continue;

    // Bölüm başlığı
    const groupRow = sheet.addRow([group.title]);
    sheet.mergeCells(`A${groupRow.number}:D${groupRow.number}`);
    groupRow.font = { bold: true };
    groupRow.getCell(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFD9D9D9" },
    };
    groupRow.getCell(1).border = THIN_BORDER;

    for (const line of groupLines) {
      const vehicleText = `${line.vehicle.brandModel} - ${line.vehicle.plate}`;

      if (line.segments.length === 0) {
        const row = sheet.addRow([vehicleText, "", "", "BOŞTA"]);
        row.getCell(1).font = { bold: true };
        row.getCell(4).font = { bold: true };
        row.eachCell(
          { includeEmpty: true },
          (cell) => (cell.border = THIN_BORDER),
        );
        continue;
      }

      for (const item of dayTimeline(line.segments, report.date)) {
        if (item.kind === "free") {
          const row = sheet.addRow([vehicleText, "", "", "BOŞTA"]);
          row.getCell(1).font = { bold: true };
          row.getCell(4).font = { bold: true };
          row.eachCell(
            { includeEmpty: true },
            (cell) => (cell.border = THIN_BORDER),
          );
          continue;
        }

        const { segment } = item;
        const person =
          segment.kind === "TEMPORARY"
            ? `${fullName(segment.user)} (geçici)`
            : fullName(segment.user);

        const row = sheet.addRow([
          vehicleText,
          person,
          item.label,
          segment.description ?? "",
        ]);
        row.alignment = { wrapText: true, vertical: "top" };
        row.getCell(1).font = { bold: true };
        row.getCell(3).alignment = { horizontal: "center", vertical: "top" };
        row.eachCell(
          { includeEmpty: true },
          (cell) => (cell.border = THIN_BORDER),
        );
      }
    }
  }
}

export async function buildDailyWorkbook(
  report: DailyVehicleReport,
): Promise<Buffer> {
  const workbook = newWorkbook();

  addDailyStatusSheet(workbook, report);
  addCancelledSheet(workbook, report.cancellations);
  addActivitySheet(workbook, report.activity);

  return toBuffer(workbook);
}

export async function buildWeeklyWorkbook(
  report: WeeklyVehicleReport,
): Promise<Buffer> {
  const workbook = newWorkbook();

  const dayColumns = report.days.map((day, index) => ({
    header: dayFormatter.format(new Date(`${day}T12:00:00Z`)),
    key: `d${index}`,
    width: 26,
  }));

  const week = addSheet(workbook, "Haftalık", [
    { header: "Plaka", key: "plate", width: 14 },
    { header: "Model", key: "model", width: 18 },
    { header: "Araç türü", key: "usage", width: 12 },
    ...dayColumns,
    { header: "Toplam (saat)", key: "hours", width: 14 },
    { header: "Mesai doluluğu", key: "utilization", width: 15 },
  ]);

  for (const row of report.vehicles) {
    const values: Record<string, string | number> = {
      plate: row.vehicle.plate,
      model: row.vehicle.brandModel,
      usage: row.vehicle.usageType
        ? USAGE_LABELS[row.vehicle.usageType]
        : "Belirlenmedi",
      hours: row.vehicle.usageType === "POOL" ? hours(row.usedMinutes) : "",
      utilization: row.utilization ?? "",
    };

    row.days.forEach((day, index) => {
      values[`d${index}`] = holdersOf(day.segments, day.date, "\n");
    });

    const added = week.addRow(values);
    added.alignment = { wrapText: true, vertical: "top" };
  }

  week.getColumn("utilization").numFmt = "0%";

  const people = addSheet(workbook, "Kişiler", [
    { header: "Kişi", key: "user", width: 24 },
    { header: "Değişken araç kullanımı (saat)", key: "hours", width: 28 },
    { header: "Kullandığı araçlar", key: "vehicles", width: 40 },
  ]);

  for (const person of report.people) {
    people.addRow({
      user: fullName(person.user),
      hours: hours(person.poolMinutes),
      vehicles: person.vehicles.join(", "),
    });
  }

  addUsageSheet(workbook, report.vehicles);
  addCancelledSheet(workbook, report.cancellations);
  addActivitySheet(workbook, report.activity);

  return toBuffer(workbook);
}
