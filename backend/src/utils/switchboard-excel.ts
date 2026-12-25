import ExcelJS from "exceljs";

// Gelen aramalar Excel'i. Gelen Aramalar ekranındaki "Excel" düğmesiyle aynı
// sütunlar ve görünüm (frontend: _components/calls/calls-excel.ts).

const C = {
    navy: "FF0B3F4C",
    zebra: "FFF5F9FA",
    line: "FFD3DEE2",
    muted: "FF5B6B70",
    white: "FFFFFFFF",
    amber: "FFB45309",
    amberSoft: "FFFEF3C7",
};

const COLUMNS = [
    { header: "Tarih", width: 12 },
    { header: "Saat", width: 8 },
    { header: "Nereden aradı", width: 28 },
    { header: "Kim aradı", width: 22 },
    { header: "Telefon", width: 16 },
    { header: "Kime aktarıldı", width: 22 },
    { header: "Sonuç", width: 16 },
    { header: "Görüşme notu", width: 50 },
];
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

export type SwitchboardExcelCall = {
    calledAt: Date;
    companyName: string | null;
    callerName: string | null;
    callerPhone: string | null;
    outcome: "CONNECTED" | "CALLBACK" | "HANDLED";
    note: string | null;
    callbackAt: Date | null;
    callbackNote: string | null;
    employee: { firstName: string; lastName: string } | null;
};

function resultText(call: SwitchboardExcelCall): string {
    if (call.outcome !== "CALLBACK") return "Aktarıldı";
    return call.callbackAt ? "Geri dönüldü" : "Geri aranacak";
}

/** Aramanın yazıya dökülmüş hali; Excel ve e-postadaki tablo aynı bilgiyi gösterir */
export function describeCall(call: SwitchboardExcelCall) {
    return {
        date: dateFmt.format(call.calledAt),
        time: timeFmt.format(call.calledAt),
        company: call.companyName ?? "",
        caller: call.callerName ?? "",
        phone: call.callerPhone ?? "",
        employee: call.employee ? `${call.employee.firstName} ${call.employee.lastName}`.trim() : "Resepsiyon",
        result: resultText(call),
        note: [call.note, call.callbackNote ? `Geri dönüş: ${call.callbackNote}` : null].filter(Boolean).join("\n"),
        waiting: call.outcome === "CALLBACK" && !call.callbackAt,
    };
}

/** calls eskiden yeniye sıralı gelir */
export async function buildSwitchboardExcel(calls: SwitchboardExcelCall[], title: string): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Akkaş Kokpit";
    workbook.created = new Date();

    const sheet = workbook.addWorksheet("Gelen aramalar", {
        views: [{ state: "frozen", ySplit: 3, showGridLines: false }],
        pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.columns = COLUMNS.map((column) => ({ width: column.width }));

    sheet.getCell("A1").value = title;
    sheet.getCell("A1").font = { bold: true, size: 14, color: { argb: C.navy } };
    sheet.getCell("A2").value = calls.length > 0 ? `${calls.length} arama` : "Kaydedilmiş arama yok";
    sheet.getCell("A2").font = { size: 9, color: { argb: C.muted } };

    const head = sheet.getRow(3);
    head.values = COLUMNS.map((column) => column.header);
    head.height = 20;
    head.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: C.white } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.navy } };
        cell.alignment = { vertical: "middle" };
    });

    calls.forEach((call, index) => {
        const info = describeCall(call);
        const row = sheet.addRow([
            info.date,
            info.time,
            info.company,
            info.caller,
            info.phone,
            info.employee,
            info.result,
            info.note,
        ]);
        row.alignment = { vertical: "top", wrapText: true };
        row.eachCell({ includeEmpty: true }, (cell) => {
            cell.border = { bottom: { style: "thin", color: { argb: C.line } } };
            if (index % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.zebra } };
        });
        if (info.waiting) {
            const cell = row.getCell(RESULT_COLUMN);
            cell.font = { bold: true, color: { argb: C.amber } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.amberSoft } };
        }
    });

    if (calls.length > 0) sheet.autoFilter = { from: "A3", to: `H${sheet.rowCount}` };

    return Buffer.from(await workbook.xlsx.writeBuffer());
}
