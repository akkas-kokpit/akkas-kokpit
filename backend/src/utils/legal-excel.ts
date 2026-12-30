import ExcelJS from "exceljs";

import type {
    LegalCaseItem,
    LegalCaseStatus,
    LegalCaseType,
    LegalFollowState,
    LegalOutcome,
    LegalPartyRole,
    LegalRisk,
} from "../types/legal.js";
import { daysUntil, todayString } from "./isg-tracking-dates.js";

/*
 * Hukuk Takip Excel çıktısı: ekranda süzülmüş dava listesi.
 * Pasif satır gri; son tarihi geçen kırmızı; 7 gün içinde duruşması ya da son tarihi olan sarı.
 * Etiketler frontend/lib/legal.ts ile aynıdır.
 */

/** Bu kadar gün (ya da daha az) kalan duruşma ve son tarih "yaklaşıyor" sayılır */
const LEGAL_WARNING_DAYS = 7;

export const TYPE_LABELS: Record<LegalCaseType, string> = {
    LAWSUIT: "Hukuk davası",
    ENFORCEMENT: "İcra",
    INSTRUCTION: "Talimat",
    MISC: "Değişik iş",
    MEDIATION: "Arabuluculuk",
    NOTICE: "İhtarname",
};
export const STATUS_LABELS: Record<LegalCaseStatus, string> = {
    PREPARATION: "Hazırlık",
    PENDING: "Açık",
    DECIDED: "Karara çıkmış",
    APPEAL: "İstinafta",
    CASSATION: "Temyizde",
    FINALIZED: "Kesinleşti",
    CLOSED: "Kapandı",
};
export const FOLLOW_LABELS: Record<LegalFollowState, string> = {
    OBJECTED: "İtiraz var, durdurulmuş",
    STOPPED: "Durdurulmuş",
    LAPSED: "Takipsizlik, kapalı",
};
const PARTY_LABELS: Record<LegalPartyRole, string> = {
    CLAIMANT: "Davacı / alacaklı",
    DEFENDANT: "Davalı / borçlu",
};
export const OUTCOME_LABELS: Record<LegalOutcome, string> = {
    WON: "Kazanıldı",
    LOST: "Kaybedildi",
    PARTIAL: "Kısmen",
    SETTLED: "Sulh",
    WITHDRAWN: "Feragat",
};
export const RISK_LABELS: Record<LegalRisk, string> = { LOW: "Düşük", MEDIUM: "Orta", HIGH: "Yüksek" };

const BORDER_SIDE = { style: "thin", color: { argb: "FFD5DDE0" } } as const;
const BORDER: Partial<ExcelJS.Borders> = {
    top: BORDER_SIDE,
    left: BORDER_SIDE,
    bottom: BORDER_SIDE,
    right: BORDER_SIDE,
};

const COLUMNS = [
    { header: "Son durum", key: "note", width: 50 },
    { header: "Firma / müşteri", key: "company", width: 28 },
    { header: "Tür", key: "type", width: 14 },
    { header: "Dosya no", key: "fileNo", width: 16 },
    { header: "Birim", key: "court", width: 30 },
    { header: "Konu", key: "subject", width: 36 },
    { header: "Tarafımız", key: "party", width: 18 },
    { header: "Karşı taraf", key: "counterparty", width: 28 },
    { header: "Avukat", key: "lawyer", width: 24 },
    { header: "Durum", key: "status", width: 14 },
    { header: "Takip", key: "follow", width: 22 },
    { header: "Pasif", key: "passive", width: 8 },
    { header: "Sonuç", key: "outcome", width: 12 },
    { header: "Risk", key: "risk", width: 9 },
    { header: "Açılış tarihi", key: "openedAt", width: 13 },
    { header: "Dosya borcu / dava değeri (TL)", key: "amount", width: 19 },
    { header: "Yatan para (TL)", key: "paid", width: 16 },
    { header: "Yatma tarihi", key: "paidAt", width: 13 },
    { header: "Sonraki duruşma", key: "hearing", width: 18 },
    { header: "Son tarih", key: "deadline", width: 32 },
];

/** "2026-11-04" → "04.11.2026" */
export function trDate(value: string | null): string {
    return value ? value.split("-").reverse().join(".") : "";
}

function fillFor(item: LegalCaseItem, today: string): string | null {
    if (item.isPassive) return "FFBFBFBF";
    const deadline = item.nextDeadline ? daysUntil(item.nextDeadline.dueDate, today) : null;
    const hearing = item.nextHearing ? daysUntil(item.nextHearing.date, today) : null;
    if (deadline !== null && deadline < 0) return "FFFDE2E2";
    const soon = (days: number | null) => days !== null && days <= LEGAL_WARNING_DAYS;
    return soon(deadline) || soon(hearing) ? "FFFEF3C7" : null;
}

export async function buildLegalCasesWorkbook(items: LegalCaseItem[]): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Akkaş Kokpit";
    workbook.created = new Date();
    const today = todayString();

    const sheet = workbook.addWorksheet("Hukuki Dosyalar", { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.columns = COLUMNS;
    sheet.getColumn("amount").numFmt = "#,##0.00";
    sheet.getColumn("paid").numFmt = "#,##0.00";

    const header = sheet.getRow(1);
    header.height = 22;
    header.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF115E67" } };
        cell.alignment = { vertical: "middle" };
        cell.border = BORDER;
    });

    for (const item of items) {
        const row = sheet.addRow({
            company: item.company?.name ?? item.clientName ?? "",
            type: TYPE_LABELS[item.type],
            fileNo: item.fileNo ?? "",
            court: item.court ?? "",
            subject: item.subject ?? "",
            party: item.partyRole ? PARTY_LABELS[item.partyRole] : "",
            counterparty: item.counterparty ?? "",
            lawyer: item.lawyer?.name ?? "",
            status: STATUS_LABELS[item.status],
            follow: item.followState ? FOLLOW_LABELS[item.followState] : "",
            passive: item.isPassive ? "Pasif" : "",
            outcome: item.outcome ? OUTCOME_LABELS[item.outcome] : "",
            risk: item.risk ? RISK_LABELS[item.risk] : "",
            openedAt: trDate(item.openedAt),
            amount: item.amount,
            paid: item.paidAmount,
            paidAt: trDate(item.paidAt),
            hearing: item.nextHearing
                ? [trDate(item.nextHearing.date), item.nextHearing.time].filter(Boolean).join(" ")
                : "",
            deadline: item.nextDeadline ? `${trDate(item.nextDeadline.dueDate)} ${item.nextDeadline.title}` : "",
            note: item.lastNote ? `${trDate(item.lastNote.date)}: ${item.lastNote.text}` : "",
        });
        const fill = fillFor(item, today);
        row.eachCell({ includeEmpty: true }, (cell) => {
            cell.border = BORDER;
            cell.alignment = { vertical: "top", wrapText: true };
            if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        });
    }

    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };
    return Buffer.from(await workbook.xlsx.writeBuffer());
}
