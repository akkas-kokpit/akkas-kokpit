import type { Cell, Row, Workbook, Worksheet } from "exceljs";

import {
    checkOutText,
    companionsOf,
    daySummary,
    loadVisitorDay,
    longDate,
    saveBlob,
    stayMinutes,
    type VisitorDayData,
    type VisitorDayOptions,
} from "@/app/(dashboard)/_components/visitors/visitor-day-data";
import { personName, visitTime, type Visit } from "@/lib/visitors";
import { formatPhone } from "@/lib/phone";

// ---------------------------------------------------------------
// Günlük ziyaretçi listesi (Excel). PDF ile aynı veri ve aynı düzen,
// tek sayfada: başlık, özet kutuları, gelenler, beklenip gelmeyen /
// henüz gelmeyen ön kayıtlar, iptal edilenler. Excel'de her kişi tam
// bir satırdır (yanındakiler de firma/ev sahibi/saat bilgisiyle), böylece
// süzme ve sıralama bozulmaz. Renkler uygulamanın temasından.
// ---------------------------------------------------------------

const C = {
    navy: "FF0B3F4C",
    accent: "FF6AD6F0",
    navySoft: "FFE6F2F5",
    zebra: "FFF5F9FA",
    line: "FFD3DEE2",
    text: "FF1A2B30",
    muted: "FF5B6B70",
    white: "FFFFFFFF",
    green: "FF15803D",
    greenSoft: "FFDCFCE7",
    amber: "FFB45309",
    amberSoft: "FFFEF3C7",
    red: "FFB91C1C",
    redSoft: "FFFEE2E2",
    gray: "FF6B7280",
    graySoft: "FFEEF0F2",
};

/** A..Q: her bölüm aynı sütun düzenini kullanır, başlıklar bölüme göre değişir */
const COLUMN_WIDTHS = [5, 26, 24, 22, 15, 22, 16, 16, 16, 14, 10, 11, 12, 13, 8, 32, 20];
const LAST_COL = "Q";
const STAY_COL = 14; // N
const NOTE_COL = 16; // P

const ARRIVED_HEADERS = [
    "#", "Ad soyad", "Kiminle", "Firma", "Telefon", "Ziyaret edilen", "Ekip", "Amaç", "Lokasyon", "Oda",
    "Ön kayıt", "Giriş", "Çıkış", "Süre (sa:dk)", "Kart", "Not", "Kaydeden",
];
const MISSED_HEADERS = [
    "#", "Ad soyad", "Yanındakiler", "Firma", "Telefon", "Ziyaret edilen", "Ekip", "Amaç", "Lokasyon", "Oda",
    "Beklenen", "Durum", "", "", "", "Not", "Kaydeden",
];
const CANCELLED_HEADERS = [
    "#", "Ad soyad", "Yanındakiler", "Firma", "Telefon", "Ziyaret edilen", "Ekip", "Amaç", "Lokasyon", "Oda",
    "Beklenen", "İptal saati", "", "", "", "Not", "Kaydeden",
];

type CellValue = string | number | null;
type CellStyle = { color?: string; bg?: string; bold?: boolean };
/** styles: 0 tabanlı sütun sırası -> stil */
type DataRow = { values: CellValue[]; companion?: boolean; styles?: Partial<Record<number, CellStyle>> };

/**
 * Seçilen günün (YYYY-MM-DD) ziyaretçi listesini Excel (.xlsx) olarak indirir.
 */
export async function downloadVisitorDayExcel(options: VisitorDayOptions) {
    const [{ default: ExcelJS }, data, logo] = await Promise.all([
        import("exceljs"),
        loadVisitorDay(options),
        loadLogo(),
    ]);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Akkaş Kokpit";
    workbook.created = new Date();

    const sheet = workbook.addWorksheet("Ziyaretçi listesi", {
        views: [{ showGridLines: false }],
        pageSetup: {
            orientation: "landscape",
            paperSize: 9,
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
        },
    });
    sheet.columns = COLUMN_WIDTHS.map((width) => ({ width }));

    writeHeader(sheet, workbook, data, logo);
    let rowNo = writeStats(sheet, data) + 2;

    // --- Gelenler -------------------------------------------------
    const arrivedRows = buildArrivedRows(data.arrived);
    const arrivedHead = writeSection(sheet, rowNo, {
        title: "Gelen ziyaretçiler",
        count: data.arrived.length,
        color: C.navy,
        soft: C.navySoft,
        headers: ARRIVED_HEADERS,
        rows: arrivedRows,
        empty: "Bu gün giriş yapan ziyaretçi yok.",
    });
    if (arrivedRows.length > 0) {
        sheet.autoFilter = { from: `A${arrivedHead}`, to: `${LAST_COL}${arrivedHead}` };
    }
    rowNo = sheet.rowCount + 2;

    // --- Gelmeyenler ----------------------------------------------
    if (data.missed.length > 0) {
        const color = data.isPastDay ? C.red : C.amber;
        const soft = data.isPastDay ? C.redSoft : C.amberSoft;
        const status = data.isPastDay ? "Gelmedi" : "Bekleniyor";
        writeSection(sheet, rowNo, {
            title: data.isPastDay ? "Beklenip gelmeyenler" : "Henüz gelmeyen ön kayıtlar",
            count: data.missed.length,
            color,
            soft,
            headers: MISSED_HEADERS,
            rows: data.missed.map((v, index) => ({
                values: notArrivedValues(v, index, status),
                styles: { 1: { bold: true }, 10: { bold: true }, 11: { color, bg: soft, bold: true } },
            })),
        });
        rowNo = sheet.rowCount + 2;
    }

    // --- İptaller -------------------------------------------------
    if (data.cancelled.length > 0) {
        writeSection(sheet, rowNo, {
            title: "İptal edilenler",
            count: data.cancelled.length,
            color: C.gray,
            soft: C.graySoft,
            headers: CANCELLED_HEADERS,
            rows: data.cancelled.map((v, index) => ({
                values: notArrivedValues(v, index, v.cancelledAt ? visitTime(v.cancelledAt) : "-"),
                styles: { 1: { bold: true } },
            })),
        });
        rowNo = sheet.rowCount + 2;
    }

    const footer = sheet.getCell(`A${rowNo}`);
    footer.value = `Akkaş Kokpit · Ziyaretçi listesi · ${longDate(data.day)} · Oluşturma: ${nowText()}`;
    footer.font = { italic: true, size: 9, color: { argb: C.muted } };

    const buffer = await workbook.xlsx.writeBuffer();
    saveBlob(
        new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        `Ziyaretçi listesi ${options.day}.xlsx`,
    );
}

// ---------------------------------------------------------------
// Satırlar
// ---------------------------------------------------------------

function buildArrivedRows(arrived: Visit[]): DataRow[] {
    const rows: DataRow[] = [];
    arrived.forEach((v, index) => {
        const minutes = stayMinutes(v);
        const shared = {
            company: v.company ?? "",
            host: personName(v.host),
            team: v.host.team ?? "",
            purpose: v.purpose.name,
            location: v.location.name,
            room: v.room?.name ?? "",
            checkIn: v.checkedInAt ? visitTime(v.checkedInAt) : "",
            checkOut: checkOutText(v),
            // Excel süresi gün kesri olarak tutulur, [h]:mm biçimiyle gösterilir
            stay: minutes === null ? null : minutes / 1440,
        };
        const outStyle: CellStyle | undefined =
            v.status === "CHECKED_IN"
                ? { color: C.green, bg: C.greenSoft, bold: true }
                : v.checkedOutAutomatically
                    ? { color: C.amber }
                    : undefined;

        rows.push({
            values: [
                index + 1, v.visitorName, "", shared.company, formatPhone(v.phone), shared.host, shared.team,
                shared.purpose, shared.location, shared.room, v.expectedAt ? visitTime(v.expectedAt) : "",
                shared.checkIn, shared.checkOut, shared.stay, v.badgeNo ?? "", v.note ?? "", personName(v.createdBy),
            ],
            styles: { 1: { bold: true }, 11: { bold: true }, ...(outStyle ? { 12: outStyle } : {}) },
        });
        for (const name of companionsOf(v)) {
            rows.push({
                companion: true,
                values: [
                    "", name, v.visitorName, shared.company, "", shared.host, shared.team, shared.purpose,
                    shared.location, shared.room, "", shared.checkIn, shared.checkOut, shared.stay, "", "", "",
                ],
                styles: outStyle ? { 12: outStyle } : undefined,
            });
        }
    });
    return rows;
}

/** Gelmeyen ve iptal edilen kayıtlar: L sütunu bölüme göre durum ya da iptal saati */
function notArrivedValues(v: Visit, index: number, statusText: string): CellValue[] {
    return [
        index + 1, v.visitorName, companionsOf(v).join(", "), v.company ?? "", formatPhone(v.phone), personName(v.host),
        v.host.team ?? "", v.purpose.name, v.location.name, v.room?.name ?? "",
        v.expectedAt ? visitTime(v.expectedAt) : "", statusText, "", "", "", v.note ?? "", personName(v.createdBy),
    ];
}

// ---------------------------------------------------------------
// Bloklar
// ---------------------------------------------------------------

function writeHeader(sheet: Worksheet, workbook: Workbook, data: VisitorDayData, logo: string | null) {
    sheet.getRow(1).height = 30;
    sheet.getRow(2).height = 22;
    for (const r of [1, 2]) {
        for (let c = 1; c <= COLUMN_WIDTHS.length; c++) fill(sheet.getRow(r).getCell(c), C.navy);
    }

    sheet.mergeCells("C1:L1");
    const title = sheet.getCell("C1");
    title.value = "Günlük ziyaretçi listesi";
    title.font = { bold: true, size: 16, color: { argb: C.white } };
    title.alignment = { vertical: "bottom" };

    sheet.mergeCells("C2:L2");
    const subtitle = sheet.getCell("C2");
    subtitle.value = `${longDate(data.day)} · ${data.locationName ?? "Tüm lokasyonlar"}`;
    subtitle.font = { size: 11, color: { argb: C.accent } };
    subtitle.alignment = { vertical: "top" };

    sheet.mergeCells(`M1:${LAST_COL}2`);
    const printed = sheet.getCell("M1");
    printed.value = `Oluşturma\n${nowText()}`;
    printed.font = { size: 9, color: { argb: "FFD4F1F8" } };
    printed.alignment = { horizontal: "right", vertical: "middle", wrapText: true };

    if (logo) {
        const imageId = workbook.addImage({ base64: logo, extension: "png" });
        sheet.addImage(imageId, { tl: { col: 0.15, row: 0.1 }, ext: { width: 76, height: 48 } });
    }
}

/** Özet kutuları (4. satır etiket, 5. satır sayı). Son kullanılan satır numarasını döner. */
function writeStats(sheet: Worksheet, data: VisitorDayData): number {
    const s = daySummary(data);
    const stats: { label: string; value: number; color: string; soft: string }[] = [
        { label: "Toplam kişi", value: s.people, color: C.navy, soft: C.navySoft },
        { label: "Ziyaret", value: s.visits, color: C.navy, soft: C.navySoft },
        { label: "Hâlâ binada", value: s.inside, color: C.green, soft: C.greenSoft },
        { label: "Çıkış yaptı", value: s.left, color: C.gray, soft: C.graySoft },
        {
            label: data.isPastDay ? "Gelmedi" : "Bekleniyor",
            value: s.missed,
            color: data.isPastDay ? C.red : C.amber,
            soft: data.isPastDay ? C.redSoft : C.amberSoft,
        },
        { label: "İptal", value: s.cancelled, color: C.gray, soft: C.graySoft },
    ];
    sheet.getRow(5).height = 26;
    stats.forEach((stat, index) => {
        const col = index + 2; // B..G
        const label = sheet.getRow(4).getCell(col);
        const value = sheet.getRow(5).getCell(col);
        label.value = stat.label;
        label.font = { size: 9, color: { argb: C.muted } };
        value.value = stat.value;
        value.font = { bold: true, size: 16, color: { argb: stat.color } };
        value.alignment = { horizontal: "left", vertical: "middle" };
        for (const cell of [label, value]) {
            fill(cell, stat.soft);
            cell.border = { left: { style: "thick", color: { argb: stat.color } } };
        }
    });
    return 5;
}

/** Bölüm başlığı + tablo başlığı + satırlar. Tablo başlığının satır numarasını döner. */
function writeSection(
    sheet: Worksheet,
    start: number,
    section: {
        title: string;
        count: number;
        color: string;
        soft: string;
        headers: string[];
        rows: DataRow[];
        empty?: string;
    },
): number {
    sheet.mergeCells(`A${start}:${LAST_COL}${start}`);
    const title = sheet.getCell(`A${start}`);
    title.value = `${section.title}  (${section.count})`;
    title.font = { bold: true, size: 12, color: { argb: section.color } };
    title.alignment = { vertical: "middle" };
    fill(title, section.soft);
    title.border = { left: { style: "thick", color: { argb: section.color } } };
    sheet.getRow(start).height = 22;

    const headRowNo = start + 1;
    const head = sheet.getRow(headRowNo);
    head.values = section.headers;
    head.height = 18;
    for (let col = 1; col <= COLUMN_WIDTHS.length; col++) {
        const cell = head.getCell(col);
        cell.font = { bold: true, color: { argb: C.white } };
        cell.alignment = { vertical: "middle" };
        fill(cell, section.color);
    }

    if (section.rows.length === 0 && section.empty) {
        const cell = sheet.getCell(`B${headRowNo + 1}`);
        cell.value = section.empty;
        cell.font = { italic: true, color: { argb: C.muted } };
        return headRowNo;
    }

    section.rows.forEach((dataRow, index) => {
        const row = sheet.getRow(headRowNo + 1 + index);
        row.values = dataRow.values;
        styleDataRow(row, dataRow, index % 2 === 1);
    });
    return headRowNo;
}

function styleDataRow(row: Row, dataRow: DataRow, zebra: boolean) {
    for (let col = 1; col <= COLUMN_WIDTHS.length; col++) {
        const cell = row.getCell(col);
        const own = dataRow.styles?.[col - 1];
        cell.alignment = { horizontal: "left", vertical: "top", wrapText: col === NOTE_COL || col === 3 };
        cell.border = { bottom: { style: "thin", color: { argb: C.line } } };
        cell.font = {
            bold: own?.bold,
            italic: dataRow.companion,
            color: { argb: own?.color ?? (dataRow.companion || col === 1 ? C.muted : C.text) },
        };
        if (col === STAY_COL) cell.numFmt = "[h]:mm";
        if (own?.bg) fill(cell, own.bg);
        else if (zebra) fill(cell, C.zebra);
    }
}

// ---------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------

function fill(cell: Cell, argb: string) {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function nowText() {
    return new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
}

/** Beyaz logo (koyu başlık bandı için). Yüklenemezse logosuz devam edilir. */
async function loadLogo(): Promise<string | null> {
    try {
        const response = await fetch("/brand/akkas-kokpit-logo-beyaz.png");
        if (!response.ok) return null;
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        return `data:image/png;base64,${btoa(binary)}`;
    } catch {
        return null;
    }
}