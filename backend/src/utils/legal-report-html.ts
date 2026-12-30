import type {
    LegalCaseDetail,
    LegalCaseItem,
    LegalDeadlineItem,
    LegalDocumentItem,
    LegalDocumentType,
    LegalExpenseItem,
    LegalExpenseType,
    LegalHearingItem,
    LegalNoteItem,
} from "../types/legal.js";
import { FOLLOW_LABELS, OUTCOME_LABELS, RISK_LABELS, STATUS_LABELS, TYPE_LABELS, trDate } from "./legal-excel.js";

/*
 * Avukatın Hukuki Dosyalar'da yaptıklarının günlük rapora eklenen metni. Dosyanın
 * önceki ve sonraki hali karşılaştırılır; her fark bir madde olur, altına dosyanın
 * bütün bilgileri yazılır. Biçim OSGB
 * hareketleriyle aynıdır (osgb-report-html.ts): çalışan değiştiremez, rapor
 * gönderilirken sunucu ekler. Özel dosya olduğu başlıkta yazar.
 */

const EXPENSE_LABELS: Record<LegalExpenseType, string> = {
    FEE: "Harç",
    EXPERT: "Bilirkişi",
    ATTORNEY: "Vekâlet ücreti",
    NOTIFICATION: "Tebligat / posta",
    OTHER: "Diğer",
};
const DOCUMENT_LABELS: Record<LegalDocumentType, string> = {
    PETITION: "Dilekçe",
    DECISION: "Karar",
    MINUTES: "Tutanak",
    POWER_OF_ATTORNEY: "Vekâletname",
    EXPERT_REPORT: "Bilirkişi raporu",
    NOTICE: "İhtarname",
    OTHER: "Diğer",
};

export type LegalChangeAction = "CREATED" | "UPDATED" | "DELETED";

/** Tek bir fark. key aynı kaydı tanır: rapor gitmeden yeniden değişirse madde çoğalmaz */
export type LegalChange = {
    key: string;
    action: LegalChangeAction;
    /** "Duruşma" gibi kayıt ya da "Durum" gibi dosya alanı */
    name: string;
    isField?: boolean;
    from?: string;
    to: string;
};

const NONE = "boş";
const money = (value: number) =>
    `${value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const quoted = (value: string) => `“${value.trim()}”`;
const VERBS: Record<LegalChangeAction, string> = { CREATED: "eklendi", UPDATED: "güncellendi", DELETED: "kaldırıldı" };

/** Kaydın adı ve içeriği; hem yapılan işlemde hem dosya bilgilerinde aynı yazılır */
type RecordText<T> = { name: string; content: (item: T) => string };

const NOTE: RecordText<LegalNoteItem> = {
    name: "Son durum",
    content: (item) => `${trDate(item.date)} ${quoted(item.text)}`,
};
const HEARING: RecordText<LegalHearingItem> = {
    name: "Duruşma",
    content: (item) =>
        [
            [trDate(item.date), item.time].filter(Boolean).join(" "),
            item.room && `Salon: ${item.room}`,
            item.result && `Sonuç: ${quoted(item.result)}`,
        ]
            .filter(Boolean)
            .join(", "),
};
const DEADLINE: RecordText<LegalDeadlineItem> = {
    name: "Yapılacak iş",
    content: (item) =>
        `${item.title}, son tarih ${trDate(item.dueDate)}${item.isCompleted ? ", tamamlandı" : ""}${item.note ? `, not: ${quoted(item.note)}` : ""}`,
};
const EXPENSE: RecordText<LegalExpenseItem> = {
    name: "Masraf",
    content: (item) =>
        `${trDate(item.date)} ${EXPENSE_LABELS[item.type]}, ${money(item.amount)}, ${item.isPaid ? "ödendi" : "ödenmedi"}${item.note ? `, not: ${quoted(item.note)}` : ""}`,
};
const DOCUMENT: RecordText<LegalDocumentItem> = {
    name: "Belge",
    content: (item) => `${DOCUMENT_LABELS[item.type]} (${item.fileName})`,
};

/** "Duruşma güncellendi: 15.01.2027 10:30 (önceki: 10.01.2027 10:30)" */
export function recordText(name: string, action: LegalChangeAction, content: string, from?: string): string {
    return `${name} ${VERBS[action]}: ${content}${action === "UPDATED" && from ? ` (önceki: ${from})` : ""}`;
}

function recordChanges<T extends { id: number }>(before: T[], after: T[], { name, content }: RecordText<T>): LegalChange[] {
    const old = new Map(before.map((item) => [item.id, content(item)]));
    const kept = new Set(after.map((item) => item.id));
    const change = (item: T, action: LegalChangeAction): LegalChange => ({
        key: `${name}:${item.id}`,
        action,
        name,
        from: old.get(item.id),
        to: content(item),
    });
    return [
        ...after
            .filter((item) => old.get(item.id) !== content(item))
            .map((item) => change(item, old.has(item.id) ? "UPDATED" : "CREATED")),
        ...before.filter((item) => !kept.has(item.id)).map((item) => change(item, "DELETED")),
    ];
}

/** Dosyanın rapora yazılan alanları, ekrandaki adlarıyla */
function fieldsOf(item: LegalCaseItem): Record<string, [label: string, value: string | null]> {
    return {
        owner: ["Firma / müşteri", item.company?.name ?? item.clientName],
        person: ["Dosya muhatabı", item.person?.name ?? null],
        lawyer: ["Avukat", item.lawyer?.name ?? null],
        type: ["Tür", TYPE_LABELS[item.type]],
        status: ["Durum", STATUS_LABELS[item.status]],
        followState: ["Takip", item.followState && FOLLOW_LABELS[item.followState]],
        outcome: ["Sonuç", item.outcome && OUTCOME_LABELS[item.outcome]],
        risk: ["Risk", item.risk && RISK_LABELS[item.risk]],
        amount: ["Dosya borcu / dava değeri", item.amount === null ? null : money(item.amount)],
        paidAmount: ["Yatan para", item.paidAmount === null ? null : money(item.paidAmount)],
        paidAt: ["Yatma tarihi", item.paidAt && trDate(item.paidAt)],
        counterparty: ["Karşı taraf", item.counterparty],
        counterpartyLawyer: ["Karşı taraf vekili", item.counterpartyLawyer],
        subject: ["Konu", item.subject],
        court: ["Birim", item.court],
        fileNo: ["Dosya no", item.fileNo],
        decisionNo: ["Karar no", item.decisionNo],
        openedAt: ["Açılış tarihi", item.openedAt && trDate(item.openedAt)],
        description: ["Açıklama", item.description],
        passive: ["Takip listesi", item.isPassive ? "pasif" : "aktif"],
    };
}

export function legalCaseChanges(before: LegalCaseDetail, after: LegalCaseDetail): LegalChange[] {
    const old = fieldsOf(before);
    const fields = Object.entries(fieldsOf(after)).flatMap(([name, [label, value]]): LegalChange[] => {
        const from = old[name]![1] ?? NONE;
        const to = value ?? NONE;
        if (from === to) return [];
        return [
            {
                key: `field:${after.id}:${name}`,
                action: "UPDATED",
                name: label,
                isField: true,
                from,
                to,
            },
        ];
    });
    return [
        ...fields,
        ...recordChanges(before.notes, after.notes, NOTE),
        ...recordChanges(before.hearings, after.hearings, HEARING),
        ...recordChanges(before.deadlines, after.deadlines, DEADLINE),
        ...recordChanges(before.expenses, after.expenses, EXPENSE),
        ...recordChanges(before.documents, after.documents, DOCUMENT),
    ];
}

export function fieldText(label: string, from: string, to: string): string {
    return `${label}: ${from} → ${to}`;
}

/** Maddelerin üstündeki dosya başlığı */
export function legalCaseHeader(item: LegalCaseItem): { title: string; info: string } {
    return {
        title: item.counterparty ?? item.subject ?? item.fileNo ?? "Hukuki dosya",
        info: [
            item.isPrivate && "Özel dosya",
            item.company?.name ?? item.clientName ?? item.person?.name,
            TYPE_LABELS[item.type],
            item.court,
            item.fileNo,
        ]
            .filter(Boolean)
            .join(" · "),
    };
}

/** ExternalReportActivity.details */
export type LegalActivityDetails = {
    caseId: number;
    isPrivate: boolean;
    key: string;
    info: string;
    /** İlk hali: rapor gitmeden birkaç kez değişse de "önceki" gerçekten önceki olsun */
    from?: string;
};

type LegalReportActivity = { companyName: string; note: string; details: unknown; reportDate: Date };

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
        .replace(/\r\n|\r|\n/g, "<br>");
}

const list = (items: string[]) => (items.length ? `<ul>${items.join("")}</ul>` : "");
const line = (text: string, nested = "") => `<li><p>${text}</p>${nested}</li>`;

/** Başlıkta yazanlar dışında dosyanın dolu olan bütün bilgileri */
function caseInfo(item: LegalCaseDetail): string {
    const { owner: _owner, person: _person, type: _type, court: _court, fileNo: _fileNo, counterparty: _title, passive: _passive, ...fields } = fieldsOf(item);
    const rows = Object.values(fields)
        .filter(([, value]) => value)
        .map(([label, value]) => `${label}: ${escapeHtml(value!)}`);
    if (item.isPassive) rows.unshift("Pasif dosya");

    const records = <T>(title: string, items: T[], { content }: RecordText<T>) =>
        items.length ? [line(title, list(items.map((record) => line(escapeHtml(content(record))))))] : [];
    return list([
        line(rows.join(" · ")),
        ...records("Son durum notları", item.notes, NOTE),
        ...records("Duruşmalar", item.hearings, HEARING),
        ...records("Yapılacak işler", item.deadlines, DEADLINE),
        ...records("Masraflar", item.expenses, EXPENSE),
        ...records("Belgeler", item.documents, DOCUMENT),
    ]);
}

/**
 * Dosya başına: başlık, o gün yapılan işlemler ve dosyanın bütün bilgileri.
 * cases: dosyaların şu anki hali; kaldırılmış dosyada bulunmaz, yalnızca işlem yazılır.
 */
export function buildLegalReportHtml(
    activities: LegalReportActivity[],
    cases: LegalCaseDetail[],
    reportDate: Date,
): string {
    const currentDate = reportDate.toISOString().slice(0, 10);
    const byId = new Map(cases.map((item) => [item.id, item]));
    const groups = new Map<number, { title: string; info: string; lines: string[] }>();

    for (const item of activities) {
        const { caseId, info } = item.details as LegalActivityDetails;
        const current = byId.get(caseId);
        const header = current ? legalCaseHeader(current) : { title: item.companyName, info };
        const group = groups.get(caseId) ?? { ...header, lines: [] };
        // Önceki günden kalan harekete tarihi eklenir (OSGB ve Teşvik notlarıyla aynı)
        const date = item.reportDate.toISOString().slice(0, 10);
        group.lines.push(line(`${escapeHtml(item.note)}${date !== currentDate ? ` (${trDate(date)})` : ""}`));
        groups.set(caseId, group);
    }
    if (groups.size === 0) return "";

    const items = [...groups].map(([caseId, { title, info, lines }]) => {
        const current = byId.get(caseId);
        return line(
            `<strong>${escapeHtml(title)}</strong> – ${escapeHtml(info)}`,
            list([
                line("<strong>Yapılan işlemler</strong>", list(lines)),
                ...(current ? [line("<strong>Dosya bilgileri</strong>", caseInfo(current))] : []),
            ]),
        );
    });
    return `<p><strong>Hukuk Takip - Dosya Hareketleri</strong></p>${list(items)}`;
}
