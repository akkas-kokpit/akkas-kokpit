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
        usage: USAGE_LABELS[row.vehicle.usageType],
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

export async function buildDailyWorkbook(
  report: DailyVehicleReport,
): Promise<Buffer> {
  const workbook = newWorkbook();

  const summary = addSheet(workbook, "Özet", [
    { header: "Plaka", key: "plate", width: 14 },
    { header: "Model", key: "model", width: 20 },
    { header: "Araç türü", key: "usage", width: 12 },
    { header: "Kimde", key: "holders", width: 50 },
    { header: "Kullanım (saat)", key: "hours", width: 15 },
    { header: "Mesai doluluğu", key: "utilization", width: 15 },
  ]);

  for (const row of report.vehicles) {
    summary.addRow({
      plate: row.vehicle.plate,
      model: row.vehicle.brandModel,
      usage: USAGE_LABELS[row.vehicle.usageType],
      holders: holdersOf(row.segments, report.date, ", "),
      hours: row.vehicle.usageType === "POOL" ? hours(row.usedMinutes) : "",
      utilization: row.utilization ?? "",
    });
  }

  for (const vehicle of report.unusedVehicles) {
    summary.addRow({
      plate: vehicle.plate,
      model: vehicle.brandModel,
      usage: USAGE_LABELS[vehicle.usageType],
      holders: "Kullanılmadı",
      hours: 0,
      utilization: vehicle.usageType === "POOL" ? 0 : "",
    });
  }

  summary.getColumn("utilization").numFmt = "0%";

  addUsageSheet(workbook, report.vehicles);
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
      usage: USAGE_LABELS[row.vehicle.usageType],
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
