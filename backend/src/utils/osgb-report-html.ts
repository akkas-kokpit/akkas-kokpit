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

const VOWEL_SUFFIX: Record<string, string> = {
    a: "ın",
    ı: "ın",
    e: "in",
    i: "in",
    o: "un",
    u: "un",
    ö: "ün",
    ü: "ün",
};

/**
 * İsme iyelik eki ekler: "Ceren Yılmaz" → "Ceren Yılmaz'ın",
 * "Ali" → "Ali'nin". Ünlü bulunamazsa ek eklemez.
 */
function withPossessive(name: string): string {
    const lower = name.toLocaleLowerCase("tr-TR");
    const lastVowel = [...lower].reverse().find((ch) => ch in VOWEL_SUFFIX);

    if (!lastVowel) return name;

    const endsWithVowel = lower.slice(-1) in VOWEL_SUFFIX;
    const suffix = VOWEL_SUFFIX[lastVowel];

    // Ünlüyle biten isimlerde kaynaştırma "n" harfi gelir: Ali'nin, Ayşe'nin
    return endsWithVowel ? `${name}'n${suffix}` : `${name}'${suffix}`;
}

/** "0532 111 22 33 numaralı Muhasebe Sorumlusu" (olmayan parça atlanır) */
function contactPrefix(contact: OsgbContactDetails): string {
    const phone = clean(contact.phone);
    const title = clean(contact.title);

    return [phone ? `${escapeHtml(phone)} numaralı` : "", escapeHtml(title)]
        .filter(Boolean)
        .join(" ");
}

function contactEmail(contact: OsgbContactDetails): string {
    const email = clean(contact.email);
    return email ? ` (e-posta: ${escapeHtml(email)})` : "";
}

/** Maddenin cümlesi ve (ziyarette) altındaki ayrıntı listesi */
type ActivityLine = { sentence: string; nested?: string };

function visitLine(
    company: string,
    visit: OsgbVisitDetails,
): ActivityLine {
    const date = clean(visit.visitDate);
    const dateText = date ? `${formatDate(date)} tarihli ` : "";

    const rows: [string, string][] = [
        ["Açıklama", clean(visit.description)],
        ["Ziyaret tarihi", date ? formatDate(date) : ""],
        ["Başlangıç saati", clean(visit.startTime)],
        ["Bitiş saati", clean(visit.endTime)],
        ["Ziyaret durumu", clean(visit.status)],
        ["Doktor", clean(visit.doctor)],
        [
            "Kişisel",
            visit.isPersonal == null ? "" : visit.isPersonal ? "Evet" : "Hayır",
        ],
        ["Ziyaret eden", clean(visit.visitedBy)],
        ["Ziyaret türü", clean(visit.visitType)],
        ["Kayıt eden", clean(visit.recordedBy)],
    ];

    const details = rows
        .filter(([, value]) => value)
        .map(
            ([label, value]) =>
                `<li><p>${label}: ${multiline(value)}</p></li>`,
        )
        .join("");

    return {
        sentence: `<strong>${company}</strong> firmasına ${dateText}ziyaret tamamlandı.`,
        nested: details ? `<ul>${details}</ul>` : undefined,
    };
}

function activitySentence(item: OsgbReportActivity): string | null {
    const company = escapeHtml(item.companyName);
    const details = (item.details ?? {}) as Record<string, unknown>;

    switch (item.activityType as OsgbActivityType) {
        case "NOTE_CREATED":
        case "NOTE_UPDATED":
        case "NOTE_DELETED": {
            const text = multiline(clean((details as OsgbNoteDetails).text));

            if (!text) {
                const verb =
                    item.activityType === "NOTE_CREATED"
                        ? "not düşüldü"
                        : item.activityType === "NOTE_UPDATED"
                          ? "not güncellendi"
                          : "not silindi";
                return `<strong>${company}</strong> firmasına ilişkin ${verb}.`;
            }

            if (item.activityType === "NOTE_CREATED") {
                return `<strong>${company}</strong> firmasına ilişkin “${text}” notu düşüldü.`;
            }
            if (item.activityType === "NOTE_UPDATED") {
                return `<strong>${company}</strong> firmasına ilişkin not “${text}” olarak güncellendi.`;
            }
            return `<strong>${company}</strong> firmasına ilişkin “${text}” notu silindi.`;
        }

        case "CONTACT_CREATED":
        case "CONTACT_UPDATED":
        case "CONTACT_DELETED": {
            const contact = details as OsgbContactDetails;
            const fullName = clean(contact.fullName);
            const prefix = contactPrefix(contact);

            // Kişi adı gelmediyse (eski kayıtlar) yalnızca olay yazılır.
            if (!fullName) {
                const lead = prefix ? `${prefix} ` : "";
                const verb =
                    item.activityType === "CONTACT_CREATED"
                        ? "eklendi"
                        : item.activityType === "CONTACT_UPDATED"
                          ? "güncellendi"
                          : "sistemden silindi";
                return `<strong>${company}</strong> firmasına ilişkin ${lead}iletişim bilgisi ${verb}.${contactEmail(contact)}`;
            }

            const name = escapeHtml(withPossessive(fullName));
            const lead = prefix ? `${prefix} ${name}` : name;

            if (item.activityType === "CONTACT_CREATED") {
                return (
                    `<strong>${company}</strong> firmasına ${lead} iletişim bilgisi eklendi.` +
                    contactEmail(contact)
                );
            }
            if (item.activityType === "CONTACT_UPDATED") {
                return prefix
                    ? `<strong>${company}</strong> firmasına ilişkin ${name} iletişim bilgisi ${prefix} olarak güncellendi.${contactEmail(contact)}`
                    : `<strong>${company}</strong> firmasına ilişkin ${name} iletişim bilgisi güncellendi.${contactEmail(contact)}`;
            }
            return `<strong>${company}</strong> firmasına ilişkin ${lead} iletişim bilgisi sistemden silindi.`;
        }

        default:
            return null;
    }
}

function wrap(sentence: string | null): ActivityLine | null {
    return sentence ? { sentence } : null;
}

export function buildOsgbReportHtml(
    activities: OsgbReportActivity[],
    reportDate: Date,
): string {
    const currentDate = reportDate.toISOString().slice(0, 10);

    const items = activities.flatMap((item) => {
        const line: ActivityLine | null =
            item.activityType === "VISIT_COMPLETED"
                ? visitLine(
                      escapeHtml(item.companyName),
                      (item.details ?? {}) as OsgbVisitDetails,
                  )
                : wrap(activitySentence(item));
        if (!line) return [];

        // Önceki günden kalan olaylara tarih eklenir (Teşvik notlarıyla aynı)
        const date = item.reportDate.toISOString().slice(0, 10);
        const dateLabel =
            date !== currentDate
                ? ` (${date.split("-").reverse().join(".")})`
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
