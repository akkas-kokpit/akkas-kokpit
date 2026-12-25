import { saveBlob } from "@/app/(dashboard)/_components/visitors/visitor-day-data";
import {
    ASSET_STATUS_LABELS,
    operatorLabel,
    formatPhone,
    phoneLineLabel,
    type AssetListItem,
} from "@/lib/personnel";

// ---------------------------------------------------------------
// Zimmet listesi (Excel). Ekranda süzülmüş kayıtlar, ekrandaki sırayla; her
// cihaz bir satır, başlık satırı sabit ve süzgeçli.
// ---------------------------------------------------------------

const C = {
    navy: "FF0B3F4C",
    zebra: "FFF5F9FA",
    line: "FFD3DEE2",
    muted: "FF5B6B70",
    white: "FFFFFFFF",
    amber: "FFB45309",
    amberSoft: "FFFEF3C7",
};

type CellValue = string | Date | null;

/** "2026-11-04" → Excel tarihi (gün kaymasın diye UTC gece yarısı) */
function excelDate(value: string | null | undefined): Date | null {
    return value ? new Date(`${value.slice(0, 10)}T00:00:00Z`) : null;
}

/** Zimmette ya da imha edilmiş cihazın tutanağı; diğer durumlarda tutanak beklenmez */
function reportText(a: AssetListItem): string | null {
    if (a.status === "ASSIGNED" && a.currentAssignment) return a.currentAssignment.reportFileName ? "Var" : "Eksik";
    if (a.status === "DISPOSED" && a.disposal) return a.disposal.reportFileName ? "Var" : "Eksik";
    return null;
}

/** Cep hattında numara, masa telefonunda "Dahili 123" */
function phoneText(a: AssetListItem): string | null {
    if (!a.phoneNumber) return null;
    const label = phoneLineLabel(a);
    return label?.startsWith("Dahili") ? label : formatPhone(a.phoneNumber);
}

/** Duruma göre açıklama: arıza notu, servis bilgisi ya da imha sebebi */
function noteText(a: AssetListItem): string | null {
    if (a.status === "IN_SERVICE") {
        return [a.service?.ticketNo ? `Servis kayıt no: ${a.service.ticketNo}` : null, a.faultNote].filter(Boolean).join("\n") || null;
    }
    if (a.status === "FAULTY") return a.faultNote;
    if (a.status === "DISPOSED") return a.disposal?.reason ?? null;
    if (a.status === "ASSIGNED" && a.currentAssignment?.replacedAsset) {
        return `${a.currentAssignment.replacedAsset.label} yerine verildi`;
    }
    return null;
}

const COLUMNS: { header: string; width: number; value: (a: AssetListItem) => CellValue }[] = [
    { header: "Durum", width: 13, value: (a) => ASSET_STATUS_LABELS[a.status] },
    { header: "Personel", width: 26, value: (a) => (a.status === "ASSIGNED" ? (a.holder?.fullName ?? null) : null) },
    { header: "Kategori", width: 18, value: (a) => a.category.name },
    { header: "Marka", width: 16, value: (a) => a.brand },
    { header: "Model", width: 24, value: (a) => a.model },
    { header: "Seri no", width: 20, value: (a) => a.serialNumber },
    { header: "Özellikler", width: 34, value: (a) => a.specifications },
    { header: "Telefon", width: 17, value: phoneText },
    { header: "Operatör", width: 13, value: (a) => (a.phoneNumber ? operatorLabel(a) : null) },
    { header: "Teslim tarihi", width: 14, value: (a) => excelDate(a.assignedAt) },
    { header: "Tutanak", width: 11, value: reportText },
    { header: "Son kullanan", width: 24, value: (a) => (a.status === "ASSIGNED" ? null : (a.lastHolder?.fullName ?? null)) },
    { header: "İade tarihi", width: 13, value: (a) => (a.status === "ASSIGNED" ? null : excelDate(a.returnedAt)) },
    { header: "Servis firması", width: 22, value: (a) => (a.status === "IN_SERVICE" ? (a.service?.vendor ?? null) : null) },
    { header: "Servise gidiş", width: 14, value: (a) => (a.status === "IN_SERVICE" ? excelDate(a.service?.sentAt) : null) },
    { header: "İmha tarihi", width: 13, value: (a) => (a.status === "DISPOSED" ? excelDate(a.disposal?.date) : null) },
    { header: "Açıklama", width: 36, value: noteText },
];

const REPORT_COLUMN = COLUMNS.findIndex((column) => column.header === "Tutanak") + 1;

/**
 * Zimmet listesini Excel (.xlsx) olarak indirir.
 * filterText: ekrandaki süzgecin açıklaması; başlığın altına yazılır.
 */
export async function downloadAssetsExcel(assets: AssetListItem[], filterText: string) {
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Akkaş Kokpit";
    workbook.created = new Date();

    const day = new Date().toLocaleDateString("tr-TR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "Europe/Istanbul",
    });
    const title = `Zimmet Listesi ${day}`;

    const sheet = workbook.addWorksheet("Zimmetler", {
        views: [{ state: "frozen", ySplit: 3, showGridLines: false }],
        pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "3:3" },
    });
    sheet.columns = COLUMNS.map((column) => ({ width: column.width }));

    const titleCell = sheet.getCell("A1");
    titleCell.value = title;
    titleCell.font = { bold: true, size: 14, color: { argb: C.navy } };
    const sub = sheet.getCell("A2");
    sub.value = `${assets.length} kayıt · ${filterText}`;
    sub.font = { size: 9, color: { argb: C.muted } };

    const head = sheet.getRow(3);
    head.values = COLUMNS.map((column) => column.header);
    head.height = 20;
    head.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: C.white } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.navy } };
        cell.alignment = { vertical: "middle" };
    });

    assets.forEach((asset, index) => {
        const row = sheet.addRow(COLUMNS.map((column) => column.value(asset)));
        row.eachCell({ includeEmpty: true }, (cell) => {
            cell.alignment = { vertical: "top", horizontal: "left", wrapText: true };
            cell.border = { bottom: { style: "thin", color: { argb: C.line } } };
            if (cell.value instanceof Date) cell.numFmt = "dd.mm.yyyy";
            if (index % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.zebra } };
        });
        const report = row.getCell(REPORT_COLUMN);
        if (report.value === "Eksik") {
            report.font = { bold: true, color: { argb: C.amber } };
            report.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.amberSoft } };
        }
    });

    sheet.autoFilter = {
        from: { row: 3, column: 1 },
        to: { row: Math.max(3, sheet.rowCount), column: COLUMNS.length },
    };

    const buffer = await workbook.xlsx.writeBuffer();
    saveBlob(
        new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        `${title}.xlsx`,
    );
}
