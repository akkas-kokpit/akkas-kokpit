/**
 * OSGB'den gelen olayların (tamamlanan ziyaret, not ve iletişim bilgisi
 * değişiklikleri) günlük rapora eklenen metni. Olaylar OSGB aksiyon
 * raporundan çekilir (osgb-report-sync.service.ts); eski kayıtlarda içerik
 * boş gelebilir, o zaman yalnızca firma ve olay türü yazılır. Biçim tesvik-report-html.ts
 * ile aynıdır: kalın başlık ve altında madde listesi. Çalışan değiştiremez;
 * rapor gönderilirken sunucu tarafından raporun sonuna eklenir.
 */

export const OSGB_ACTIVITY_TYPES = [
    "VISIT_COMPLETED",
    "NOTE_CREATED",
    "NOTE_UPDATED",
    "NOTE_DELETED",
    "CONTACT_CREATED",
    "CONTACT_UPDATED",
    "CONTACT_DELETED",
] as const;

export type OsgbActivityType = (typeof OSGB_ACTIVITY_TYPES)[number];

export type OsgbVisitDetails = {
    description?: string | null;
    /** YYYY-MM-DD */
    visitDate?: string | null;
    /** HH:mm */
    startTime?: string | null;
    endTime?: string | null;
    status?: string | null;
    doctor?: string | null;
    isPersonal?: boolean | null;
    visitedBy?: string | null;
    visitType?: string | null;
    recordedBy?: string | null;
};

export type OsgbNoteDetails = {
    text: string;
};

export type OsgbContactDetails = {
    fullName: string;
    title?: string | null;
    phone?: string | null;
    email?: string | null;
};

type OsgbReportActivity = {
    companyName: string;
    activityType: string | null;
    details: unknown;
    reportDate: Date;
};

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function clean(value: string | null | undefined): string {
    return (value ?? "").trim();
}

/** Çok satırlı metni rapor HTML'ine çevirir. */
function multiline(value: string): string {
    return escapeHtml(value).replace(/\r\n|\r|\n/g, "<br>");
}

/** "2026-12-01" → "01.12.2026"; tanınmayan biçimi olduğu gibi bırakır. */
function formatDate(value: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
}

/** Kullanıcının yazdığı serbest metin tırnak içinde, satır sonları korunarak. */
function quoted(value: string): string {
    return `“${multiline(value)}”`;
}

/** Maddenin cümlesi ve altındaki ayrıntı listesi */
type ActivityLine = { sentence: string; nested?: string; dateShown?: string };

/** [etiket, HTML değer] satırlarından alt liste; boş değerler atlanır. */
function detailList(rows: [string, string][]): string | undefined {
    const items = rows
        .filter(([, value]) => value)
        .map(([label, value]) => `<li><p>${label}: ${value}</p></li>`)
        .join("");

    return items ? `<ul>${items}</ul>` : undefined;
}

/**
 * Her satır sabit bir başlıkla başlar: "<FİRMA> – OSGB notu eklendi: “…”".
 * Kullanıcının yazdığı metin cümlenin içine gömülmez ve ek almaz; böylece
 * ne yazılırsa yazılsın cümle bozulmaz ve OSGB'den geldiği belli olur.
 */
function header(company: string, label: string, value?: string): string {
    const suffix = value ? `: ${value}` : "";
    return `<strong>${company}</strong> – ${label}${suffix}`;
}

function visitLine(company: string, visit: OsgbVisitDetails): ActivityLine {
    const date = clean(visit.visitDate);
    const description = clean(visit.description);
    const label = date
        ? `OSGB ziyareti tamamlandı (${formatDate(date)})`
        : "OSGB ziyareti tamamlandı";

    const optional = (value: string | null | undefined) =>
        clean(value) ? escapeHtml(clean(value)) : "";

    return {
        sentence: `<strong>${company}</strong> – ${label}`,
        dateShown: date || undefined,
        nested: detailList([
            ["Açıklama", description ? quoted(description) : ""],
            ["Başlangıç saati", optional(visit.startTime)],
            ["Bitiş saati", optional(visit.endTime)],
            ["Ziyaret durumu", optional(visit.status)],
            ["Doktor", optional(visit.doctor)],
            [
                "Kişisel",
                visit.isPersonal == null
                    ? ""
                    : visit.isPersonal
                      ? "Evet"
                      : "Hayır",
            ],
            ["Ziyaret eden", optional(visit.visitedBy)],
            ["Ziyaret türü", optional(visit.visitType)],
            ["Kayıt eden", optional(visit.recordedBy)],
        ]),
    };
}

const NOTE_LABELS: Record<string, string> = {
    NOTE_CREATED: "OSGB notu eklendi",
    NOTE_UPDATED: "OSGB notu güncellendi",
    NOTE_DELETED: "OSGB notu silindi",
};

const CONTACT_LABELS: Record<string, string> = {
    CONTACT_CREATED: "İletişim kişisi eklendi",
    CONTACT_UPDATED: "İletişim kişisi güncellendi",
    CONTACT_DELETED: "İletişim kişisi silindi",
};

function activityLine(item: OsgbReportActivity): ActivityLine | null {
    const company = escapeHtml(item.companyName);
    const details = (item.details ?? {}) as Record<string, unknown>;
    const type = item.activityType ?? "";

    if (type === "VISIT_COMPLETED") {
        return visitLine(company, details as OsgbVisitDetails);
    }

    if (type in NOTE_LABELS) {
        const text = clean((details as OsgbNoteDetails).text);
        return {
            sentence: header(
                company,
                NOTE_LABELS[type],
                text ? quoted(text) : undefined,
            ),
        };
    }

    if (type in CONTACT_LABELS) {
        const contact = details as OsgbContactDetails;
        const name = clean(contact.fullName);
        const phone = clean(contact.phone);
        const email = clean(contact.email);
        const note = clean(contact.title);

        return {
            sentence: header(
                company,
                CONTACT_LABELS[type],
                name ? quoted(name) : undefined,
            ),
            nested: detailList([
                ["Telefon", phone ? escapeHtml(phone) : ""],
                ["E-posta", email ? escapeHtml(email) : ""],
                ["Açıklama", note ? quoted(note) : ""],
            ]),
        };
    }

    return null;
}

export function buildOsgbReportHtml(
    activities: OsgbReportActivity[],
    reportDate: Date,
): string {
    const currentDate = reportDate.toISOString().slice(0, 10);

    const items = activities.flatMap((item) => {
        const line = activityLine(item);
        if (!line) return [];

        // Önceki günden kalan olaylara tarih eklenir (Teşvik notlarıyla aynı).
        // Ziyaret başlığında aynı tarih zaten yazıyorsa tekrarlanmaz.
        const date = item.reportDate.toISOString().slice(0, 10);
        const dateLabel =
            date !== currentDate && date !== line.dateShown
                ? ` (${formatDate(date)})`
                : "";

        return [
            `<li><p>${line.sentence}${dateLabel}</p>${line.nested ?? ""}</li>`,
        ];
    });

    if (items.length === 0) return "";

    return (
        `<p><strong>OSGB Akkaş - Firma Hareketleri</strong></p>` +
        `<ul>${items.join("")}</ul>`
    );
}
