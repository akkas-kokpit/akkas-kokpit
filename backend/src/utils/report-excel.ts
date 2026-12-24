import ExcelJS from "exceljs";

import type {
  ActivityItem,
  CancelledItem,
  DailyVehicleReport,
  OwnTransportItem,
  UsageSegment,
  WeeklyVehicleReport,
  WeeklyVehicleRow,
} from "../types/report.js";
import {
  END_REASON_LABELS,
  KIND_LABELS,
  USAGE_LABELS,
  fullName,
} from "./assignment-labels.js";
import { formatIstanbulDateTime, istanbulDayStart } from "./istanbul-date.js";

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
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

/** İlave kişi: "Ayşe Yılmaz", çıkarıldıysa "Ayşe Yılmaz (çıkış 11:30)" */
function passengerLabel(person: UsageSegment["passengers"][number]): string {
  return person.until
    ? `${fullName(person)} (çıkış ${timeFormatter.format(new Date(person.until))})`
    : fullName(person);
}

/** İlave kişilerin adları: "Ayşe Yılmaz, Ali Kaya (çıkış 11:30)" (yoksa boş) */
function passengerNames(segment: UsageSegment): string {
  return (segment.passengers ?? []).map(passengerLabel).join(", ");
}

/** "Şahsi: 34 ABC 123" ya da "Toplu taşıma" */
function ownTransportLabel(item: OwnTransportItem): string {
  return item.mode === "PERSONAL_VEHICLE"
    ? `Şahsi: ${item.plate ?? ""}`.trim()
    : "Toplu taşıma";
}

/**
 * Kişi o gün şirket aracıyla hiç kayıt girmeyip şahsi araç / toplu taşıma
 * seçtiyse aracı kullanmamıştır. Araçta not ya da ilave kişi varsa yine görünür.
 */
function isUnusedSegment(
  segment: UsageSegment,
  own: OwnTransportItem[],
): boolean {
  return (
    own.some((item) => item.unusedPlate) &&
    !segment.description?.trim() &&
    !segment.note?.trim() &&
    (segment.passengers ?? []).length === 0
  );
}

/** "2026-11-18" → "18.11" */
function shortDay(date: string): string {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}`;
}

function addSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: { header: string; key: string; width: number }[],
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name, {
    views: [{ state: "frozen", ySplit: 1, showGridLines: false }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  sheet.columns = columns;

  const header = sheet.getRow(1);
  header.height = 22;
  header.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = solid(WEEK.header);
    cell.border = WEEK_BORDER;
    cell.alignment = { vertical: "middle", indent: 1 };
  });

  return sheet;
}

/** Liste sayfalarının veri satırları: zebra, kenarlık, sarma */
function styleListRows(sheet: ExcelJS.Worksheet) {
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    row.eachCell({ includeEmpty: true }, (cell) => {
      if (number % 2 === 1) cell.fill = solid(WEEK.zebra);
      cell.border = WEEK_BORDER;
      cell.font = { size: 10 };
      cell.alignment = { vertical: "top", wrapText: true, indent: 1 };
    });
  });
}

function statusOf(segment: UsageSegment): string {
  if (segment.isOngoing) return "Devam ediyor";
  if (segment.isPlanned) return "Planlandı";
  return segment.endReason ? END_REASON_LABELS[segment.endReason] : "Bitti";
}

function addUsageSheet(workbook: ExcelJS.Workbook, rows: WeeklyVehicleRow[]) {
  const sheet = addSheet(workbook, "Kullanım", [
    { header: "Plaka", key: "plate", width: 14 },
    { header: "Model", key: "model", width: 20 },
    { header: "Araç türü", key: "usage", width: 12 },
    { header: "Kişi", key: "user", width: 22 },
    { header: "Atama", key: "kind", width: 10 },
    { header: "Teslim", key: "start", width: 14 },
    { header: "İade", key: "end", width: 14 },
    { header: "Durum", key: "status", width: 24 },
    { header: "Bitiren", key: "endedBy", width: 20 },
    { header: "Asıl sahibi", key: "owner", width: 20 },
    { header: "İlave kişi", key: "passengers", width: 24 },
    { header: "Yönetici notları", key: "note", width: 40 },
  ]);

  for (const row of rows) {
    for (const segment of row.segments) {
      // Not ve günlük ilave kişiler güne bağlı: haftanın günlerinden toplanır
      const daySegments = row.days.flatMap((day) =>
        day.segments
          .filter((s) => s.assignmentId === segment.assignmentId)
          .map((s) => ({ date: day.date, segment: s })),
      );
      const notes = daySegments
        .filter(({ segment: s }) => !!s.note?.trim())
        .map(({ date, segment: s }) => `${shortDay(date)}: ${s.note!.trim()}`);
      const passengers = [
        ...new Set(
          [segment, ...daySegments.map((d) => d.segment)].flatMap((s) =>
            (s.passengers ?? []).map(passengerLabel),
          ),
        ),
      ];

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
        status: statusOf(segment),
        endedBy: segment.endedBy ? fullName(segment.endedBy) : "",
        owner: segment.owner ? fullName(segment.owner) : "",
        passengers: passengers.join(", "),
        note: notes.join("\n"),
      });
    }
  }

  styleListRows(sheet);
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

  styleListRows(sheet);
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

  styleListRows(sheet);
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
 * Görünüm haftalık raporla aynı: turkuaz başlık, ince kenarlık, araç başına zebra.
 */
function addDailyStatusSheet(
  workbook: ExcelJS.Workbook,
  report: DailyVehicleReport,
) {
  const sheet = workbook.addWorksheet("Günlük araç durumu", {
    views: [{ state: "frozen", ySplit: 2, showGridLines: false }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.4,
        right: 0.4,
        top: 0.5,
        bottom: 0.5,
        header: 0.2,
        footer: 0.2,
      },
      printTitlesRow: "1:2",
    },
  });

  sheet.columns = [
    { key: "vehicle", width: 30 },
    { key: "user", width: 26 },
    { key: "time", width: 16 },
    { key: "description", width: 50 },
    { key: "managerNote", width: 40 },
  ];

  // 1. satır: gün (haftalık rapordaki gün bandı gibi)
  sheet.mergeCells("A1:E1");
  const title = sheet.getCell("A1");
  title.value = longDateFormatter.format(new Date(`${report.date}T12:00:00Z`));
  title.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
  title.fill = solid(WEEK.headerWeekend);
  title.alignment = { horizontal: "center", vertical: "middle" };
  title.border = WEEK_BORDER;
  sheet.getRow(1).height = 24;

  // 2. satır: sütun adları
  const header = sheet.getRow(2);
  header.values = [
    "ARAÇ",
    "KİŞİ",
    "SAAT",
    "AÇIKLAMA (BÖLGE)",
    "YÖNETİCİ NOTU",
  ];
  header.height = 20;
  header.eachCell((cell, col) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = solid(WEEK.header);
    cell.border = WEEK_BORDER;
    cell.alignment = {
      vertical: "middle",
      horizontal: col === 3 ? "center" : "left",
      indent: col === 3 ? 0 : 1,
    };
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

  // Önce değişkenler, sonra sabitler, en son türü belirlenmemişler; kendi içinde plaka
  const typeOrder = (usage: Line["vehicle"]["usageType"]) =>
    usage === "POOL" ? 0 : usage === "FIXED" ? 1 : 2;
  lines.sort(
    (a, b) =>
      typeOrder(a.vehicle.usageType) - typeOrder(b.vehicle.usageType) ||
      a.vehicle.plate.localeCompare(b.vehicle.plate, "tr"),
  );

  /** Bir veri satırı ekler; araç başına zebra (aynı aracın satırları aynı renk) */
  const addLine = (
    vehicle: Line["vehicle"],
    isFirstOfVehicle: boolean,
    zebra: boolean,
    person: ExcelJS.CellValue,
    time: string,
    description: ExcelJS.CellValue,
    isIdle: boolean,
    managerNote = "",
    personLines = 1,
  ) => {
    const colors = typeColors(vehicle.usageType);
    const row = sheet.addRow([
      isFirstOfVehicle
        ? {
          richText: [
            {
              text: vehicle.plate,
              font: {
                bold: true,
                size: 10,
                color: { argb: colors?.text ?? "FF000000" },
              },
            },
            {
              text: `  ${vehicle.brandModel}`,
              font: { size: 9, color: { argb: WEEK.muted } },
            },
          ],
        }
        : {
          richText: [
            {
              text: vehicle.plate,
              font: { size: 9, color: { argb: colors?.text ?? "FFB0BAC0" } },
            },
          ],
        },
      person,
      time,
      description,
      managerNote,
    ]);

    const descriptionLength =
      typeof description === "string" ? description.length : 0;
    // Satır yüksekliği en uzun hücreye göre: açıklama, yönetici notu, kişi + ilave kişi
    const lines = Math.max(
      Math.ceil(descriptionLength / 56),
      Math.ceil(managerNote.length / 44),
      personLines,
    );
    row.height = Math.max(20, lines * 14 + 6);

    for (let col = 1; col <= 5; col++) {
      const cell = row.getCell(col);
      if (zebra) cell.fill = solid(WEEK.zebra);
      cell.border = WEEK_BORDER;
      cell.alignment = {
        wrapText: true,
        vertical: "top",
        horizontal: col === 3 ? "center" : "left",
        indent: col === 3 ? 0 : 1,
      };
    }

    // Plaka hücresi aracın türünün renginde
    if (colors) row.getCell(1).fill = solid(colors.fill);

    row.getCell(3).font = { size: 10, color: { argb: WEEK.muted } };
    if (isIdle) {
      row.getCell(4).font = {
        bold: true,
        size: 10,
        color: { argb: "FF9AA5AB" },
      };
    } else {
      row.getCell(4).font = { size: 10 };
    }
    row.getCell(5).font = { size: 10 };
  };

  lines.forEach((line, index) => {
    const zebra = index % 2 === 1;

    if (line.segments.length === 0) {
      addLine(line.vehicle, true, zebra, "", "", "BOŞTA", true);
      return;
    }

    dayTimeline(line.segments, report.date).forEach((item, i) => {
      if (item.kind === "free") {
        addLine(line.vehicle, i === 0, zebra, "", "", "BOŞTA", true);
        return;
      }

      const { segment } = item;
      const passengers = passengerNames(segment);
      const person: ExcelJS.CellValue = {
        richText: [
          {
            text: fullName(segment.user),
            font: { bold: true, size: 10 },
          },
          ...(segment.kind === "TEMPORARY"
            ? [
              {
                text: "  geçici",
                font: { size: 9, italic: true, color: { argb: WEEK.muted } },
              },
            ]
            : []),
          // Araçla birlikte gidenler: adın altında
          ...(passengers
            ? [
              {
                text: `\n+ ${passengers}`,
                font: { size: 9, color: { argb: WEEK.header } },
              },
            ]
            : []),
        ],
      };

      addLine(
        line.vehicle,
        i === 0,
        zebra,
        person,
        item.label,
        segment.description ?? "",
        false,
        segment.note?.trim() ?? "",
        passengers ? 1 + Math.ceil((passengers.length + 2) / 30) : 1,
      );
    });
  });

  addOwnTransportSection(sheet, report.ownTransport);
  addTypeLegend(sheet);
}

/**
 * Araç listesinin altında: o gün şahsi araçla ya da toplu taşımayla gidenler.
 * Şirket aracı olmadığı için saat ve yönetici notu yoktur.
 */
function addOwnTransportSection(
  sheet: ExcelJS.Worksheet,
  items: OwnTransportItem[],
) {
  if (items.length === 0) return;

  const band = sheet.addRow(["ŞAHSİ ARAÇ / TOPLU TAŞIMA"]);
  sheet.mergeCells(band.number, 1, band.number, 5);
  band.height = 20;
  const title = band.getCell(1);
  title.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
  title.fill = solid(WEEK.header);
  title.border = WEEK_BORDER;
  title.alignment = { horizontal: "left", vertical: "middle", indent: 1 };

  items.forEach((item, index) => {
    const description = item.description ?? "";
    const unused = item.unusedPlate
      ? `\natanan ${item.unusedPlate} kullanılmadı`
      : "";
    const row = sheet.addRow([
      {
        richText: [
          { text: ownTransportLabel(item), font: { bold: true, size: 10 } },
          ...(unused
            ? [{ text: unused, font: { size: 9, color: { argb: WEEK.muted } } }]
            : []),
        ],
      },
      fullName(item.user),
      "",
      description,
      "",
    ]);
    const lines = Math.max(
      description
        .split("\n")
        .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 56)), 0),
      unused ? 2 : 1,
    );
    row.height = Math.max(20, lines * 14 + 6);

    for (let col = 1; col <= 5; col++) {
      const cell = row.getCell(col);
      if (index % 2 === 1) cell.fill = solid(WEEK.zebra);
      cell.border = WEEK_BORDER;
      cell.alignment = {
        wrapText: true,
        horizontal: "left",
        vertical: "top",
        indent: 1,
      };
      if (col > 1) cell.font = { size: 10, bold: col === 2 };
    }
  });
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

/* ---------- Haftalık Excel ---------- */

const WEEK = {
  header: "FF115E67",
  headerWeekend: "FF0B474E",
  weekend: "FFF1F4F5",
  zebra: "FFF8FBFB",
  border: "FFD5DDE0",
  muted: "FF6B7780",
  title: "FF0E2A30",
};

const WEEK_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: WEEK.border } },
  left: { style: "thin", color: { argb: WEEK.border } },
  bottom: { style: "thin", color: { argb: WEEK.border } },
  right: { style: "thin", color: { argb: WEEK.border } },
};

function solid(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

/** Plakanın durduğu hücrenin rengi araç türünü gösterir */
const TYPE_COLORS = {
  POOL: { fill: "FFDCEBFA", text: "FF0C447C", label: "Değişken araç" },
  FIXED: { fill: "FFFBE7C6", text: "FF7A4A06", label: "Sabit araç" },
} as const;

type UsageTypeValue = keyof typeof TYPE_COLORS;

function typeColors(usageType: UsageTypeValue | null | undefined) {
  return usageType ? TYPE_COLORS[usageType] : null;
}

/** Sayfanın altına renklerin anlamı: [Değişken araç] [Sabit araç] */
function addTypeLegend(sheet: ExcelJS.Worksheet) {
  sheet.addRow([]);
  const row = sheet.addRow(["Renkler:"]);
  row.height = 20;
  row.getCell(1).font = { bold: true, size: 9, color: { argb: WEEK.muted } };
  row.getCell(1).alignment = { vertical: "middle", horizontal: "right" };

  (["POOL", "FIXED"] as const).forEach((type, index) => {
    const colors = TYPE_COLORS[type];
    const cell = row.getCell(2 + index);
    cell.value = colors.label;
    cell.fill = solid(colors.fill);
    cell.font = { bold: true, size: 9, color: { argb: colors.text } };
    cell.border = WEEK_BORDER;
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });
}

const weekdayShort = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "UTC",
  weekday: "short",
});
const dayMonthShort = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});

function noon(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

/** "Pzt 19 Eki" */
function dayHeader(date: string): string {
  return `${weekdayShort.format(noon(date))} ${dayMonthShort.format(noon(date))}`;
}

function isWeekendDay(date: string): boolean {
  const weekday = noon(date).getUTCDay();
  return weekday === 0 || weekday === 6;
}

type RichPart = { text: string; font?: Partial<ExcelJS.Font> };

/** Açıklama sütununa bir satırda sığan yaklaşık karakter (9 punto) */
const NOTE_CHARS_PER_LINE = 34;

/** Her gün iki sütun: kullanım (plaka / kişi + saat) ve açıklama */
const DAY_SPAN = 2;

/** Hücrede alt alta kayıtlar: kalın ana bilgi, altında gri saat */
function stackedCell(
  items: {
    main: string;
    detail: string;
    mainColor?: string;
    /** İlave kişiler: saatin altında "+ Ayşe Yılmaz" */
    extra?: string;
  }[],
): {
  value: ExcelJS.CellValue;
  lines: number;
} {
  if (items.length === 0) return { value: "—", lines: 1 };

  const parts: RichPart[] = [];
  items.forEach((item, index) => {
    if (index > 0) parts.push({ text: "\n" });
    parts.push({
      text: item.main,
      font: {
        bold: true,
        size: 10,
        ...(item.mainColor ? { color: { argb: item.mainColor } } : {}),
      },
    });
    if (item.detail) {
      parts.push({
        text: `\n${item.detail}`,
        font: { size: 9, color: { argb: WEEK.muted } },
      });
    }
    if (item.extra) {
      parts.push({
        text: `\n+ ${item.extra}`,
        font: { size: 9, color: { argb: WEEK.header } },
      });
    }
  });

  const extraLines = items.reduce(
    (sum, item) =>
      sum + (item.extra ? Math.ceil((item.extra.length + 2) / 18) : 0),
    0,
  );
  return { value: { richText: parts }, lines: items.length * 2 + extraLines };
}

/**
 * Açıklama hücresi. Aynı açıklama tekrar ediyorsa bir kez yazılır;
 * gün içinde farklı kişilerin açıklaması varsa başlarına adları eklenir.
 */
function noteCell(
  notes: { who: string; text: string | null }[],
  labelWho: boolean,
  /** O güne ait yönetici notları: açıklamanın altında "Yönetici notu:" ile */
  managerNotes: { who: string; text: string | null }[] = [],
): {
  value: ExcelJS.CellValue;
  lines: number;
} {
  const unique = notes
    .filter((n): n is { who: string; text: string } => !!n.text?.trim())
    .filter((n, i, list) => list.findIndex((m) => m.text === n.text) === i);
  const uniqueManager = managerNotes
    .filter((n): n is { who: string; text: string } => !!n.text?.trim())
    .filter((n, i, list) => list.findIndex((m) => m.text === n.text) === i);

  if (unique.length === 0 && uniqueManager.length === 0) {
    return { value: "", lines: 1 };
  }

  // Gün içinde birden fazla kişi varsa kimin açıklaması olduğu yazılır
  const showWho = labelWho && new Set(notes.map((n) => n.who)).size > 1;
  const parts: RichPart[] = [];
  let lines = 0;

  unique.forEach((note, index) => {
    if (index > 0) parts.push({ text: "\n" });
    if (showWho) {
      parts.push({ text: `${note.who}: `, font: { bold: true, size: 9 } });
    }
    parts.push({ text: note.text, font: { size: 9 } });
    const length = note.text.length + (showWho ? note.who.length + 2 : 0);
    lines += Math.max(1, Math.ceil(length / NOTE_CHARS_PER_LINE));
  });

  // Yönetici notları personelin açıklamasından sonra, ayrı renkte
  const showManagerWho =
    labelWho && new Set(managerNotes.map((n) => n.who)).size > 1;
  uniqueManager.forEach((note) => {
    if (parts.length > 0) parts.push({ text: "\n" });
    const label = showManagerWho
      ? `Yönetici notu (${note.who}): `
      : "Yönetici notu: ";
    parts.push({
      text: label,
      font: { bold: true, size: 9, color: { argb: WEEK.header } },
    });
    parts.push({ text: note.text, font: { size: 9, italic: true } });
    lines += Math.max(
      1,
      Math.ceil((label.length + note.text.length) / NOTE_CHARS_PER_LINE),
    );
  });

  return { value: { richText: parts }, lines };
}

function rangeWithKind(segment: UsageSegment, date: string): string {
  const range = rangeInDay(segment, date);
  return segment.kind === "TEMPORARY" ? `${range} · geçici` : range;
}

/** Sütun numarasından (1 tabanlı) o sütunun ait olduğu gün */
function dayOfColumn(days: string[], col: number): string | undefined {
  if (col < 2) return undefined;
  return days[Math.floor((col - 2) / DAY_SPAN)];
}

/**
 * Gün bandı (1. satır) ve sütun adları (2. satır). Gövde 3. satırdan başlar. Hafta sonu günleri koyu başlık ve gri zeminle ayrılır.
 */
function weeklyGrid(
  workbook: ExcelJS.Workbook,
  name: string,
  firstColumn: { header: string; width: number },
  usageHeader: string,
  days: string[],
): ExcelJS.Worksheet {
  const columnCount = days.length * DAY_SPAN + 1;

  const sheet = workbook.addWorksheet(name, {
    views: [{ state: "frozen", xSplit: 1, ySplit: 2, showGridLines: false }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.3,
        right: 0.3,
        top: 0.5,
        bottom: 0.5,
        header: 0.2,
        footer: 0.2,
      },
      printTitlesRow: "1:2",
    },
  });

  sheet.columns = [
    { width: firstColumn.width },
    ...days.flatMap(() => [{ width: 16 }, { width: 24 }]),
  ];

  const headerStyle = (cell: ExcelJS.Cell, day: string | undefined) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = solid(
      day && isWeekendDay(day) ? WEEK.headerWeekend : WEEK.header,
    );
    cell.border = WEEK_BORDER;
  };

  // 1. satır: gün adları, her biri iki sütunu kaplar
  const dayRow = sheet.getRow(1);
  dayRow.height = 22;
  sheet.mergeCells(1, 1, 2, 1);
  sheet.getCell(1, 1).value = firstColumn.header;

  days.forEach((day, index) => {
    const col = 2 + index * DAY_SPAN;
    sheet.mergeCells(1, col, 1, col + 1);
    sheet.getCell(1, col).value = dayHeader(day);
  });

  // 2. satır: her günün altında "kullanım" ve "açıklama"
  const subRow = sheet.getRow(2);
  subRow.height = 18;
  days.forEach((_, index) => {
    const col = 2 + index * DAY_SPAN;
    sheet.getCell(2, col).value = usageHeader;
    sheet.getCell(2, col + 1).value = "AÇIKLAMA";
  });

  for (const rowNumber of [1, 2]) {
    for (let col = 1; col <= columnCount; col++) {
      const cell = sheet.getCell(rowNumber, col);
      headerStyle(cell, dayOfColumn(days, col));
      cell.alignment = {
        vertical: "middle",
        horizontal: col === 1 ? "left" : "center",
        indent: col === 1 ? 1 : 0,
      };
      if (rowNumber === 2 && col > 1) {
        cell.font = { bold: true, size: 9, color: { argb: "FFD8ECEE" } };
      }
    }
  }

  return sheet;
}

/** Gövde satırı: zebra, hafta sonu zemini, kenarlık, satır yüksekliği */
function weeklyRow(
  sheet: ExcelJS.Worksheet,
  values: ExcelJS.CellValue[],
  days: string[],
  lines: number,
  index: number,
) {
  const row = sheet.addRow(values);
  row.height = Math.max(30, Math.ceil(lines * 12.5) + 8);
  const lastCol = days.length * DAY_SPAN + 1;

  for (let col = 1; col <= lastCol; col++) {
    const cell = row.getCell(col);
    const day = dayOfColumn(days, col);
    const isDay = !!day;

    if (isDay && isWeekendDay(day)) cell.fill = solid(WEEK.weekend);
    else if (index % 2 === 1) cell.fill = solid(WEEK.zebra);

    cell.border = WEEK_BORDER;
    cell.alignment = {
      wrapText: true,
      vertical: "top",
      horizontal: isDay || col === 1 ? "left" : "center",
      indent: isDay || col === 1 ? 1 : 0,
    };

    if (cell.value === "—") {
      cell.font = { color: { argb: "FFB0BAC0" } };
      cell.alignment = { ...cell.alignment, horizontal: "center", indent: 0 };
    }
  }

  return row;
}

/** Kişi × gün: her gün plaka + saat, yanında açıklama */
function addWeeklyPeopleSheet(
  workbook: ExcelJS.Workbook,
  report: WeeklyVehicleReport,
) {
  type Usage = {
    plate: string;
    usageType: UsageTypeValue | null;
    segment: UsageSegment;
  };
  const people = new Map<
    number,
    { name: string; days: Map<string, Usage[]>; own: OwnTransportItem[] }
  >();

  for (const row of report.vehicles) {
    for (const day of row.days) {
      for (const segment of day.segments) {
        const person = people.get(segment.user.id) ?? {
          name: fullName(segment.user),
          days: new Map<string, Usage[]>(),
          own: [],
        };
        const list = person.days.get(day.date) ?? [];
        list.push({
          plate: row.vehicle.plate,
          usageType: row.vehicle.usageType,
          segment,
        });
        person.days.set(day.date, list);
        people.set(segment.user.id, person);
      }
    }
  }

  // Şahsi araç / toplu taşıma: hiç şirket aracı almamış kişiler de listeye girer
  for (const item of report.ownTransport) {
    const person = people.get(item.user.id) ?? {
      name: fullName(item.user),
      days: new Map<string, Usage[]>(),
      own: [],
    };
    person.own.push(item);
    people.set(item.user.id, person);
  }

  const sheet = weeklyGrid(
    workbook,
    "Kişiler",
    { header: "KİŞİ", width: 24 },
    "ARAÇ / SAAT",
    report.days,
  );

  const sorted = [...people.values()].sort((a, b) =>
    a.name.localeCompare(b.name, "tr"),
  );

  sorted.forEach((person, index) => {
    let lines = 1;
    /** Gün → o gün kullandığı araçların türü tekse o tür (hücre rengi için) */
    const dayTypes: (UsageTypeValue | null)[] = [];
    const cells = report.days.flatMap((date) => {
      const own = person.own.filter((item) => item.date === date);
      const usages = (person.days.get(date) ?? [])
        .filter(({ segment }) => !isUnusedSegment(segment, own))
        .sort(
          (a, b) => Date.parse(a.segment.from) - Date.parse(b.segment.from),
        );
      const types = new Set(usages.map((u) => u.usageType));
      dayTypes.push(types.size === 1 ? ([...types][0] ?? null) : null);

      const usage = stackedCell([
        ...usages.map((u) => ({
          main: u.plate,
          detail: rangeWithKind(u.segment, date),
          mainColor: typeColors(u.usageType)?.text,
          extra: passengerNames(u.segment) || undefined,
        })),
        ...own.map((item) => ({
          main: item.plate ?? ownTransportLabel(item),
          detail: item.mode === "PERSONAL_VEHICLE" ? "şahsi araç" : "",
        })),
      ]);
      const note = noteCell(
        [
          ...usages.map((u) => ({ who: u.plate, text: u.segment.description })),
          ...own.map((item) => ({
            who: ownTransportLabel(item),
            text: item.description,
          })),
        ],
        false,
        usages.map((u) => ({ who: u.plate, text: u.segment.note })),
      );
      lines = Math.max(lines, usage.lines, note.lines);
      return [usage.value, note.value];
    });

    const row = weeklyRow(
      sheet,
      [person.name, ...cells],
      report.days,
      lines,
      index,
    );
    row.getCell(1).font = { bold: true, size: 10 };

    // Plakanın yazdığı hücre aracın türünün renginde
    dayTypes.forEach((type, dayIndex) => {
      const colors = typeColors(type);
      if (colors)
        row.getCell(2 + dayIndex * DAY_SPAN).fill = solid(colors.fill);
    });
  });

  if (sorted.length === 0) {
    sheet.addRow(["Bu hafta kayıt yok."]);
  }

  addTypeLegend(sheet);
}

/** Araç × gün: her gün kişi + saat, yanında açıklama */
function addWeeklyVehiclesSheet(
  workbook: ExcelJS.Workbook,
  report: WeeklyVehicleReport,
) {
  const sheet = weeklyGrid(
    workbook,
    "Araçlar",
    { header: "ARAÇ", width: 24 },
    "KİŞİ / SAAT",
    report.days,
  );

  report.vehicles.forEach((row, index) => {
    let lines = 2;
    const cells = row.days.flatMap((day) => {
      const segments = [...day.segments].sort(
        (a, b) => Date.parse(a.from) - Date.parse(b.from),
      );
      const usage = stackedCell(
        segments.map((segment) => ({
          main: fullName(segment.user),
          detail: rangeWithKind(segment, day.date),
          extra: passengerNames(segment) || undefined,
        })),
      );
      const note = noteCell(
        segments.map((segment) => ({
          who: fullName(segment.user),
          text: segment.description,
        })),
        true,
        segments.map((segment) => ({
          who: fullName(segment.user),
          text: segment.note,
        })),
      );
      lines = Math.max(lines, usage.lines, note.lines);
      return [usage.value, note.value];
    });

    const colors = typeColors(row.vehicle.usageType);

    const added = weeklyRow(
      sheet,
      [
        {
          richText: [
            {
              text: row.vehicle.plate,
              font: {
                bold: true,
                size: 10,
                ...(colors ? { color: { argb: colors.text } } : {}),
              },
            },
            {
              text: `\n${row.vehicle.brandModel}`,
              font: { size: 9, color: { argb: WEEK.muted } },
            },
          ],
        },
        ...cells,
      ],
      report.days,
      lines,
      index,
    );

    // Plaka hücresi aracın türünün renginde
    if (colors) added.getCell(1).fill = solid(colors.fill);
  });

  addTypeLegend(sheet);
}

export async function buildWeeklyWorkbook(
  report: WeeklyVehicleReport,
): Promise<Buffer> {
  const workbook = newWorkbook();

  addWeeklyPeopleSheet(workbook, report);
  addWeeklyVehiclesSheet(workbook, report);
  addUsageSheet(workbook, report.vehicles);
  addCancelledSheet(workbook, report.cancellations);
  addActivitySheet(workbook, report.activity);

  return toBuffer(workbook);
}