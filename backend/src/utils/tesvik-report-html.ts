type TesvikReportNote = {
    companyName: string;
    note: string;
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

export function buildTesvikReportHtml(
    notes: TesvikReportNote[],
    reportDate: Date,
): string {
    if (notes.length === 0) return "";

    const items = notes.map((item) => {
        const companyName = escapeHtml(item.companyName);

        const note = escapeHtml(item.note)
            .replace(/\r\n|\r|\n/g, "<br>");

        const date = item.reportDate.toISOString().slice(0, 10);
        const currentDate = reportDate.toISOString().slice(0, 10);

        const dateLabel =
            date !== currentDate
                ? ` (${date.split("-").reverse().join(".")})`
                : "";

        return (
            `<li><p><strong>${companyName}</strong>` +
            ` firmasına ilişkin “${note}” notu düşüldü.` +
            `${dateLabel}</p></li>`
        );
    });

    return (
        `<p><strong>Teşvik Akkaş - Firma Notları</strong></p>` +
        `<ul>${items.join("")}</ul>`
    );
}