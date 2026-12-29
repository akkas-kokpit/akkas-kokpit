import ExcelJS from "exceljs";

import type { LegalCasePreviewRow, LegalCaseStatus, LegalCaseType, LegalFollowState } from "../types/legal.js";
import { normalizeSearch } from "./customer-search.js";
import { todayString } from "./isg-tracking-dates.js";
import { cellText, cellValue, invalidFile, parseAmount, parseDate } from "./legal-debt-excel.js";

/*
 * Avukatların tuttuğu "HUKUK DOSYA" Excel'i: her sekme bir firma ya da müşteri,
 * her satır bir mahkeme / icra dosyası. "DOSYA BORCU" hücresinde tutarın yanında
 * yatan para ve icranın gidişi (takipsizlik, itiraz, durdurulmuş) da yazar.
 * Gri boyalı satır pasife düşmüş dosyadır.
 */

type Column = "court" | "fileNo" | "type" | "status" | "openedAt" | "counterparty" | "debt" | "note" | "subject";

function columnOf(header: string): Column | null {
    const key = normalizeSearch(header);
    if (key === "birim") return "court";
    if (key === "dosya no") return "fileNo";
    if (key === "dosya turu") return "type";
    if (key === "dosya durumu") return "status";
    if (key.startsWith("dosya acilis tarihi")) return "openedAt";
    if (key.startsWith("dosya aciklama")) return "subject";
    if (key === "dosya borcu") return "debt";
    if (key.startsWith("borclu") || key.startsWith("karsi taraf")) return "counterparty";
    return /(^| )not(u|lar)?$/.test(key) ? "note" : null;
}

function typeOf(value: string): LegalCaseType | null {
    const key = normalizeSearch(value);
    if (key.includes("talimat")) return "INSTRUCTION";
    if (key.includes("degisik is")) return "MISC";
    if (key.includes("icra")) return "ENFORCEMENT";
    if (key.includes("arabulucu")) return "MEDIATION";
    return key.includes("dava") ? "LAWSUIT" : null;
}

function statusOf(value: string): LegalCaseStatus | null {
    const key = normalizeSearch(value);
    if (key.startsWith("acik")) return "PENDING";
    if (key.startsWith("karar")) return "DECIDED";
    if (key.startsWith("istinaf")) return "APPEAL";
    if (key.startsWith("temyiz")) return "CASSATION";
    if (key.startsWith("kesinles")) return "FINALIZED";
    return key.startsWith("kapa") ? "CLOSED" : null;
}

const DATE = /\d{1,2}[./]\d{1,2}[./]\d{4}/g;
const MONEY = /\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?/g;
/** Alanlara aktarılan ya da anlamı tutarla birlikte zaten belli olan sözcükler */
const KNOWN_WORD = /^(kapali|dosya|takipsizlik|durdu\w*|takibe|itiraz|var|talimat|tl|yatan|para|yatmis|bakiye|borc|miktari|i)$/;

type ParsedDebt = Pick<LegalCasePreviewRow, "amount" | "paidAmount" | "paidAt" | "followState"> & {
    /** Alanlara sığmayan bir şey yazıyorsa hücrenin tamamı not olur */
    extra: string | null;
    warning: string | null;
};

/** "Yatan Para ₺10.000,00 17/05/2024 Bakiye Borç Miktari ₺67.849,29", "₺8.277,61 (KAPALI-TAKİPSİZLİK)" … */
export function parseDebtCell(value: string | number | Date | null): ParsedDebt {
    const empty: ParsedDebt = {
        amount: null,
        paidAmount: null,
        paidAt: null,
        followState: null,
        extra: null,
        warning: null,
    };
    if (value === null || value instanceof Date) return empty;
    if (typeof value === "number") return { ...empty, amount: parseAmount(value) ?? null };

    const raw = value.trim();
    const key = normalizeSearch(raw);
    const followState: LegalFollowState | null = key.includes("takipsizlik")
        ? "LAPSED"
        : key.includes("itiraz")
          ? "OBJECTED"
          : /durdu|iflas/.test(key)
            ? "STOPPED"
            : null;

    const withoutDates = raw.replace(DATE, " ");
    const numbers = (withoutDates.match(MONEY) ?? []).map((part) => parseAmount(part) ?? null);
    const words = normalizeSearch(withoutDates.replace(MONEY, " ")).split(" ");
    const extra = words.some((word) => word && !KNOWN_WORD.test(word)) ? raw.replace(/\s+/g, " ") : null;

    const hasPayment = /\byat(an|mis)\b/.test(key);
    if (numbers.length > (hasPayment ? 2 : 1) || numbers.includes(null) || numbers.includes(0)) {
        return { ...empty, followState, extra: raw.replace(/\s+/g, " "), warning: "Dosya borcu okunamadı, not olarak eklenir" };
    }
    return {
        amount: (hasPayment ? numbers[1] : numbers[0]) ?? null,
        paidAmount: (hasPayment ? numbers[0] : null) ?? null,
        paidAt: hasPayment ? (parseDate(raw.match(DATE)?.[0] ?? null) ?? null) : null,
        followState,
        extra,
        warning: null,
    };
}

/** Tema beyazının koyusu ya da açık-orta gri dolgu */
function isGray(cell: ExcelJS.Cell | null): boolean {
    const fill = cell?.fill;
    if (fill?.type !== "pattern" || fill.pattern !== "solid") return false;
    // tint, ExcelJS'in tipinde yok ama dosyadan okunur
    const color = fill.fgColor as { argb?: string; theme?: number; tint?: number } | undefined;
    if (color?.theme !== undefined) return color.theme === 0 && (color.tint ?? 0) < -0.04;
    const rgb = /^[0-9a-f]{2}([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color?.argb ?? "");
    if (!rgb) return false;
    const parts = rgb.slice(1).map((part) => parseInt(part, 16));
    const max = Math.max(...parts);
    return max - Math.min(...parts) <= 12 && max >= 0x70 && max <= 0xf2;
}

/** İlk 10 satırda "Birim" ve "Dosya No" sütunlarının olduğu satır */
function findHeader(sheet: ExcelJS.Worksheet) {
    for (let number = 1; number <= Math.min(10, sheet.rowCount); number++) {
        const columns = new Map<Column, number>();
        let noteHeader = "";
        sheet.getRow(number).eachCell((cell, col) => {
            const header = cellText(cell, 200) ?? "";
            const column = columnOf(header);
            if (!column || columns.has(column)) return;
            columns.set(column, col);
            if (column === "note") noteHeader = header.replace(/[\s:]+$/, "");
        });
        if (columns.has("court") && columns.has("fileNo")) return { number, columns, noteHeader };
    }
    return null;
}

/** Tarih hücresi, "31.01.2023" ya da "2023-01-31 14:31:00" */
function dayOf(value: string | number | Date | null): string | null | undefined {
    const iso = typeof value === "string" ? /^\s*(\d{4}-\d{2}-\d{2})/.exec(value) : null;
    const date = iso ? new Date(`${iso[1]}T00:00:00.000Z`) : value;
    return parseDate(date);
}

export async function parseLegalCaseWorkbook(
    buffer: Buffer,
): Promise<{ rows: Omit<LegalCasePreviewRow, "exists">[]; skippedSheets: string[] }> {
    const workbook = new ExcelJS.Workbook();
    try {
        await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
        throw invalidFile("Excel dosyası okunamadı. Dosyayı Excel'de açıp yeniden .xlsx olarak kaydedin.");
    }

    const today = todayString();
    const rows: Omit<LegalCasePreviewRow, "exists">[] = [];
    const skippedSheets: string[] = [];

    for (const sheet of workbook.worksheets) {
        const name = sheet.name.trim();
        const header = findHeader(sheet);
        if (!header) {
            if (sheet.actualRowCount > 0) skippedSheets.push(name);
            continue;
        }

        for (let number = header.number + 1; number <= sheet.rowCount; number++) {
            const cell = (column: Column) => {
                const col = header.columns.get(column);
                return col ? sheet.getRow(number).getCell(col) : null;
            };
            const line = (column: Column, max: number) => cellText(cell(column), max)?.replace(/\s+/g, " ") ?? null;

            const court = line("court", 200);
            const fileNo = line("fileNo", 100);
            let counterparty = line("counterparty", 300);
            if (!fileNo && !counterparty) continue;

            const warnings: string[] = [];
            const type = typeOf(line("type", 100) ?? "");
            if (!type) warnings.push(`Dosya türü okunamadı: "${line("type", 40) ?? ""}"`);
            const statusText = line("status", 200) ?? "";
            const status = statusOf(statusText);
            if (!status) warnings.push(`Dosya durumu okunamadı: "${statusText}"`);

            const openedCell = cell("openedAt");
            let openedAt = dayOf(openedCell && cellValue(openedCell));
            if (openedAt === undefined || (openedAt !== null && (openedAt < "1990-01-01" || openedAt > today))) {
                warnings.push(`Açılış tarihi hatalı görünüyor: ${line("openedAt", 40)}`);
                openedAt = null;
            } else if (openedAt === null) {
                warnings.push("Açılış tarihi yazılmamış");
            }

            const creditor = /^ALACAKLI\s*:\s*/i.test(counterparty ?? "");
            if (creditor) {
                counterparty = counterparty!.replace(/^ALACAKLI\s*:\s*/i, "");
                warnings.push("Karşı taraf alacaklı yazılmış: borçlu biziz diye eklenir");
            }

            const debtCell = cell("debt");
            const { extra, warning, ...debt } = parseDebtCell(debtCell && cellValue(debtCell));
            if (warning) warnings.push(warning);
            const note = cellText(cell("note"), 4800);
            // "Açık (2024-12-06 00:00:00.0)": UYAP'ın durum yanına yazdığı ikinci tarih
            const statusDate = /\((\d{4})-(\d{2})-(\d{2})/.exec(statusText);

            rows.push({
                source: `${name}, ${number}. satır`,
                sheet: name,
                type: type ?? "LAWSUIT",
                status: status ?? "PENDING",
                court,
                fileNo,
                openedAt,
                counterparty,
                partyRole: creditor ? "DEFENDANT" : null,
                subject: line("subject", 300),
                ...debt,
                isPassive: isGray(cell("court")) || isGray(cell("fileNo")),
                description: statusDate
                    ? `Excel'de dosya durumunun yanında ${statusDate[3]}.${statusDate[2]}.${statusDate[1]} tarihi yazıyor.`
                    : null,
                notes: [...(extra ? [`Dosya borcu: ${extra}`] : []), ...(note ? [`${header.noteHeader}: ${note}`] : [])],
                warnings,
            });
        }
    }

    if (rows.length === 0) {
        throw invalidFile("Dosyada okunacak satır bulunamadı. Sütunlarda en az Birim ve Dosya No olmalı.");
    }
    return { rows, skippedSheets };
}
