import ExcelJS from "exceljs";

import { AppError } from "../errors/app-error.js";
import type {
    LegalCustomerStatus,
    LegalDebtItem,
    LegalDebtResult,
    LegalDebtStage,
    LegalNoticeDelivery,
} from "../types/legal-debt.js";
import { normalizeSearch } from "./customer-search.js";
import { HTTP_STATUS } from "./http-status.js";
import { todayString } from "./isg-tracking-dates.js";

/*
 * Alacak Takibi'nin Excel'i. Bugüne kadar elle tutulan "İHTAR GÖNDERİLENLER"
 * dosyasının düzeni: her aşama ayrı sayfa (İHTAR, İCRA, ARABULUCUYA GİDENLER,
 * İHTAR SONRASI KAPANANLAR), sütun adları aynı. Çıktı da aynı düzendedir.
 */

/* ---------------------------------- Okuma ---------------------------------- */

export type ParsedDebtRow = {
    source: string;
    stage: SheetStage;
    unit: string;
    debtorName: string;
    date: string | null;
    noticeAmount: number | null;
    balance: number | null;
    contact: string | null;
    customerStatus: LegalCustomerStatus | null;
    note: string | null;
    noteDate: string;
    previousNotes: string | null;
    warnings: string[];
};

/** Sayfa adından aşama. "İHTAR SONRASI KAPANANLAR" ihtardan önce denenir. */
/** Excel'de sayfası olan aşamalar */
type SheetStage = Exclude<LegalDebtStage, "TRANSFERRED">;

function stageOfSheet(name: string): SheetStage | null {
    const key = normalizeSearch(name);
    if (key.includes("kapan")) return "CLOSED";
    if (key.includes("arabul")) return "MEDIATION";
    if (key.includes("icra")) return "ENFORCEMENT";
    return key.includes("ihtar") ? "NOTICE" : null;
}

type Column = "date" | "unit" | "debtor" | "balance" | "notice" | "contact" | "status" | "note" | "previous";

function columnOf(header: string): Column | null {
    const key = normalizeSearch(header);
    if (key === "tarih") return "date";
    if (key.startsWith("hizmet veren") || key.startsWith("alacakli")) return "unit";
    if (key === "firma" || key.startsWith("borclu")) return "debtor";
    if (key.startsWith("guncel bakiye")) return "balance";
    if (key.startsWith("ihtar cekilen tutar")) return "notice";
    if (key.startsWith("iletisim")) return "contact";
    if (key.startsWith("calisma durumu")) return "status";
    if (key.startsWith("onceki gorusme")) return "previous";
    return key.endsWith("tarihli not") || key === "son not" ? "note" : null;
}

export function cellValue(cell: ExcelJS.Cell): string | number | Date | null {
    const value = cell.value;
    if (value === null || value === undefined) return null;
    if (typeof value === "number" || typeof value === "string" || value instanceof Date) return value;
    if (typeof value === "object" && "result" in value) {
        const result = value.result;
        return typeof result === "number" || typeof result === "string" || result instanceof Date ? result : null;
    }
    return cell.text || null;
}

export function cellText(cell: ExcelJS.Cell | null, max: number): string | null {
    if (!cell) return null;
    const value = cellValue(cell);
    const text = value instanceof Date ? trDate(value.toISOString().slice(0, 10)) : String(value ?? "").trim();
    return text ? text.slice(0, max) : null;
}

/** 47186.8, "251.056,30 TL", "54.960 TL"; okunamazsa undefined */
export function parseAmount(value: string | number | Date | null): number | null | undefined {
    if (value === null) return null;
    if (typeof value === "number") return Math.round(value * 100) / 100;
    if (value instanceof Date) return undefined;
    const raw = value.replace(/tl|₺|\s/gi, "");
    if (!raw) return null;
    if (/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(raw)) return Number(raw.replace(/\./g, "").replace(",", "."));
    return /^-?\d+\.\d{1,2}$/.test(raw) ? Number(raw) : undefined;
}

/** Date hücresi ya da "17.12.2026"; okunamazsa undefined */
export function parseDate(value: string | number | Date | null): string | null | undefined {
    if (value === null) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString().slice(0, 10);
    const match = /^\s*(\d{1,2})[./](\d{1,2})[./](\d{4})\s*$/.exec(String(value));
    if (!match) return String(value).trim() ? undefined : null;
    const iso = `${match[3]}-${match[2]!.padStart(2, "0")}-${match[1]!.padStart(2, "0")}`;
    const date = new Date(`${iso}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : undefined;
}

export function invalidFile(message: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code: "LEGAL_IMPORT_INVALID" });
}

/** İlk 10 satırda "FİRMA" ve "GÜNCEL BAKİYESİ" sütunlarının olduğu satır */
function findHeader(sheet: ExcelJS.Worksheet) {
    for (let number = 1; number <= Math.min(10, sheet.rowCount); number++) {
        const columns = new Map<Column, number>();
        let noteHeader = "";
        sheet.getRow(number).eachCell((cell, col) => {
            const header = cellText(cell, 200) ?? "";
            const column = columnOf(header);
            if (!column || columns.has(column)) return;
            columns.set(column, col);
            if (column === "note") noteHeader = header;
        });
        if (columns.has("debtor") && columns.has("balance")) {
            const noteDate = parseDate(/\d{1,2}\.\d{1,2}\.\d{4}/.exec(noteHeader)?.[0] ?? null);
            return { number, columns, noteDate: noteDate ?? null };
        }
    }
    return null;
}

export async function parseLegalDebtWorkbook(
    buffer: Buffer,
): Promise<{ rows: ParsedDebtRow[]; skippedSheets: string[] }> {
    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
        throw invalidFile("Excel dosyası okunamadı. Dosyayı Excel'de açıp yeniden .xlsx olarak kaydedin.");
    }

    const today = todayString();
    const rows: ParsedDebtRow[] = [];
    const skippedSheets: string[] = [];

    for (const sheet of workbook.worksheets) {
        const stage = stageOfSheet(sheet.name);
        const header = stage && findHeader(sheet);
        if (!stage || !header) {
            if (sheet.actualRowCount > 0) skippedSheets.push(sheet.name.trim());
            continue;
        }

        for (let number = header.number + 1; number <= sheet.rowCount; number++) {
            const cell = (column: Column) => {
                const col = header.columns.get(column);
                return col ? sheet.getRow(number).getCell(col) : null;
            };
            const raw = (column: Column) => {
                const found = cell(column);
                return found ? cellValue(found) : null;
            };
            const debtorName = cellText(cell("debtor"), 300)?.replace(/\s+/g, " ");
            if (!debtorName) continue;

            const warnings: string[] = [];

            let date = parseDate(raw("date"));
            if (date === undefined || (date !== null && (date < "2015-01-01" || date > today))) {
                warnings.push(`Tarih hatalı görünüyor: ${cellText(cell("date"), 40)}`);
                date = null;
            } else if (date === null) {
                warnings.push("Tarih yazılmamış");
            }

            let noticeAmount = parseAmount(raw("notice"));
            if (noticeAmount === undefined || (noticeAmount !== null && noticeAmount < 0)) {
                warnings.push(`İhtar tutarı okunamadı: "${cellText(cell("notice"), 40)}"`);
                noticeAmount = null;
            }
            let balance = parseAmount(raw("balance"));
            if (balance === undefined) {
                warnings.push(`Güncel bakiye okunamadı: "${cellText(cell("balance"), 40)}"`);
                balance = null;
            } else if (balance === null) {
                warnings.push("Güncel bakiye yazılmamış");
            }

            const status = normalizeSearch(cellText(cell("status"), 100) ?? "");
            const noteDate = header.noteDate ?? date ?? today;
            rows.push({
                source: `${sheet.name.trim()}, ${number}. satır`,
                stage,
                unit: (cellText(cell("unit"), 100) ?? "").replace(/\s+/g, " "),
                debtorName,
                date,
                noticeAmount,
                balance,
                contact: cellText(cell("contact"), 2000),
                customerStatus: status.startsWith("aktif") ? "ACTIVE" : status.startsWith("pasif") ? "PASSIVE" : null,
                note: cellText(cell("note"), 10_000),
                noteDate: noteDate > today ? today : noteDate,
                previousNotes: cellText(cell("previous"), 10_000),
                warnings,
            });
        }
    }

    if (rows.length === 0) {
        throw invalidFile(
            "Dosyada okunacak satır bulunamadı. Sayfa adlarında İHTAR, İCRA, ARABULUCU ya da KAPANAN, sütunlarda FİRMA ve GÜNCEL BAKİYESİ olmalı.",
        );
    }
    return { rows, skippedSheets };
}

/* ---------------------------------- Yazma ---------------------------------- */

const SHEETS: { stage: LegalDebtStage; name: string }[] = [
    { stage: "NOTICE", name: "İHTAR" },
    { stage: "MEDIATION", name: "ARABULUCUYA GİDENLER" },
    { stage: "ENFORCEMENT", name: "İCRA" },
    { stage: "TRANSFERRED", name: "HUKUKİ DOSYAYA AKTARILAN" },
    { stage: "CLOSED", name: "KAPANANLAR" },
];
const STATUS_LABELS: Record<LegalCustomerStatus, string> = {
    ACTIVE: "Aktif",
    PASSIVE: "Pasif",
    TERMINATED: "Feshedildi",
};
const DELIVERY_LABELS: Record<LegalNoticeDelivery, string> = {
    WAITING: "Tebliğ bekleniyor",
    DELIVERED: "Tebliğ edildi",
    RETURNED: "Adrese ulaşılamadı",
};
const RESULT_LABELS: Record<LegalDebtResult, string> = {
    COLLECTED: "Tahsil edildi",
    PARTIAL: "Kısmen tahsil edildi",
    UNCOLLECTED: "Tahsil edilemedi",
    DROPPED: "Takipten vazgeçildi",
};

const BORDER_SIDE = { style: "thin", color: { argb: "FFD5DDE0" } } as const;
const BORDER: Partial<ExcelJS.Borders> = {
    top: BORDER_SIDE,
    left: BORDER_SIDE,
    bottom: BORDER_SIDE,
    right: BORDER_SIDE,
};

const COLUMNS = [
    { header: "TARİH", key: "date", width: 12 },
    { header: "HİZMET VEREN", key: "unit", width: 28 },
    { header: "FİRMA", key: "debtor", width: 40 },
    { header: "GÜNCEL BAKİYESİ", key: "balance", width: 17 },
    { header: "İHTAR ÇEKİLEN TUTAR", key: "notice", width: 20 },
    { header: "İHTAR TARİHİ", key: "noticeDate", width: 14 },
    { header: "GÖNDERİLDİĞİ TARİH", key: "sentAt", width: 18 },
    { header: "TEBLİĞ TARİHİ", key: "deliveredAt", width: 18 },
    { header: "MUACCELİYET", key: "acceleration", width: 14 },
    { header: "TAHSİL EDİLEN", key: "collected", width: 15 },
    { header: "İLETİŞİM", key: "contact", width: 32 },
    { header: "ÇALIŞMA DURUMU", key: "status", width: 16 },
    { header: "AVUKAT", key: "lawyer", width: 20 },
    { header: "SORUMLU", key: "collector", width: 20 },
    { header: "SONUÇ", key: "result", width: 18 },
    { header: "SON NOT", key: "note", width: 50 },
    { header: "ÖNCEKİ GÖRÜŞME NOTLARI", key: "previous", width: 60 },
];

/** "2026-11-04" → "04.11.2026" */
function trDate(value: string | null): string {
    return value ? value.split("-").reverse().join(".") : "";
}

export async function buildLegalDebtWorkbook(
    items: { item: LegalDebtItem; notes: { date: string; text: string }[] }[],
): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Akkaş Kokpit";
    workbook.created = new Date();
    const noteText = (note: { date: string; text: string }) => `${trDate(note.date)} - ${note.text}`;

    for (const { stage, name } of SHEETS) {
        const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
        sheet.columns = COLUMNS;
        for (const key of ["balance", "notice", "acceleration", "collected"]) sheet.getColumn(key).numFmt = "#,##0.00";
        sheet.getRow(1).eachCell((cell) => {
            cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF115E67" } };
            cell.border = BORDER;
        });

        for (const { item, notes } of items.filter((entry) => entry.item.stage === stage)) {
            const row = sheet.addRow({
                date: trDate(item.stageDate),
                noticeDate: trDate(item.noticeDate),
                sentAt: trDate(item.noticeSentAt),
                deliveredAt: item.noticeDeliveredAt
                    ? trDate(item.noticeDeliveredAt)
                    : item.noticeDelivery
                      ? DELIVERY_LABELS[item.noticeDelivery]
                      : "",
                unit: item.company.name,
                debtor: item.debtorName,
                balance: item.balance,
                notice: item.noticeAmount,
                acceleration: item.accelerationAmount,
                collected: item.collected || null,
                contact: item.contact ?? "",
                status: item.customerStatus ? STATUS_LABELS[item.customerStatus] : "",
                lawyer: item.lawyer?.name ?? "",
                collector: item.collector?.name ?? "",
                result: item.result ? RESULT_LABELS[item.result] : "",
                note: notes[0] ? noteText(notes[0]) : "",
                // Excel hücresi en fazla 32.767 karakter alır
                previous: notes.slice(1).map(noteText).join("\n").slice(0, 32_000),
            });
            row.eachCell({ includeEmpty: true }, (cell) => {
                cell.border = BORDER;
                cell.alignment = { vertical: "top", wrapText: true };
            });
        }
        sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
}
