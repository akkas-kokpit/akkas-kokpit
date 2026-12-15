import { saveBlob } from "@/app/(dashboard)/_components/visitors/visitor-day-data";
import { OUTCOME_LABELS, personName, type SwitchboardCall } from "@/lib/calls";
import { formatPhone } from "@/lib/phone";

// ---------------------------------------------------------------
// Gelen aramalar listesi (Excel). Ekrandaki tabloyla aynı sütunlar; her arama
// bir satır, başlık satırı sabit ve süzgeçli.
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

const COLUMNS: { header: string; width: number }[] = [
    { header: "Tarih", width: 12 },
    { header: "Saat", width: 8 },
    { header: "Nereden aradı", width: 28 },
    { header: "Kim aradı", width: 22 },
    { header: "Telefon", width: 16 },
    { header: "Kime aktarıldı", width: 22 },
    { header: "Sonuç", width: 16 },
    { header: "Görüşme notu", width: 50 },
];
/** Sonuç sütunu (1'den başlar): bekleyen geri aramalar turuncu */
const RESULT_COLUMN = 7;

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Istanbul",
});
const timeFmt = new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
});

/** Aktarıldı / Geri aranacak / Geri dönüldü */
function resultText(call: SwitchboardCall): string {
    if (call.outcome === "CALLBACK" && call.callbackAt) return "Geri dönüldü";
    return OUTCOME_LABELS[call.outcome];
}

/** Aramaları (eskiden yeniye) Excel (.xlsx) olarak indirir. title: dosya adı ve sayfa başlığı. */
export async function downloadCallsExcel(calls: SwitchboardCall[], title: string) {
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Akkaş Kokpit";
    workbook.created = new Date();

    const sheet = workbook.addWorksheet("Gelen aramalar", {
        views: [{ state: "frozen", ySplit: 3, showGridLines: false }],
        pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.columns = COLUMNS.map((column) => ({ width: column.width }));

    const titleCell = sheet.getCell("A1");
    titleCell.value = title;
    titleCell.font = { bold: true, size: 14, color: { argb: C.navy } };
    const sub = sheet.getCell("A2");
    sub.value = `${calls.length} arama`;
    sub.font = { size: 9, color: { argb: C.muted } };

    const head = sheet.getRow(3);
    head.values = COLUMNS.map((column) => column.header);
    head.height = 20;
    head.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: C.white } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.navy } };
        cell.alignment = { vertical: "middle" };
    });

    const sorted = [...calls].sort((a, b) => a.calledAt.localeCompare(b.calledAt));
    sorted.forEach((call, index) => {
        const at = new Date(call.calledAt);
        const row = sheet.addRow([
            dateFmt.format(at),
            timeFmt.format(at),
            call.companyName ?? "",
            call.callerName ?? "",
            formatPhone(call.callerPhone),
            call.employee ? personName(call.employee) : "Resepsiyon",
            resultText(call),
            // Görüşme notu; geri dönüldüyse altında geri dönüş notu
            [call.note, call.callbackNote ? `Geri dönüş: ${call.callbackNote}` : null].filter(Boolean).join("\n"),
        ]);
        row.alignment = { vertical: "top", wrapText: true };
        row.eachCell({ includeEmpty: true }, (cell) => {
            cell.border = { bottom: { style: "thin", color: { argb: C.line } } };
            if (index % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.zebra } };
        });
        if (call.isCallbackPending) {
            const cell = row.getCell(RESULT_COLUMN);
            cell.font = { bold: true, color: { argb: C.amber } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.amberSoft } };
        }
    });

    if (sorted.length > 0) {
        sheet.autoFilter = { from: "A3", to: `H${sheet.rowCount}` };
    }

    const buffer = await workbook.xlsx.writeBuffer();
    saveBlob(
        new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        `${title}.xlsx`,
    );
}