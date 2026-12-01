import { apiFetch } from "@/lib/api";

/** KVKK aydınlatma metni (backend: /auth/me/disclosure) */
export type DisclosureStatus = {
    disclosure: {
        version: string;
        title: string;
        /** Hukukçunun son metni gelene kadar true: pencerede "Taslak" yazar */
        draft: boolean;
        body: string;
    };
    /** Kişinin bu sürümü okuduğu an (ISO); okumadıysa null */
    acknowledgedAt: string | null;
};

export async function fetchMyDisclosure(): Promise<DisclosureStatus> {
    return apiFetch<DisclosureStatus>("/auth/me/disclosure", { cache: "no-store" });
}

/** "Okudum ve anladım" kaydı. Onay değil, bilgilendirmenin kanıtı. */
export async function acknowledgeDisclosure(version: string): Promise<DisclosureStatus> {
    return apiFetch<DisclosureStatus>("/auth/me/disclosure/acknowledge", {
        method: "POST",
        body: JSON.stringify({ version }),
    });
}


/* ------------------------------------------------------------------ */
/* Aydınlatma kayıtları (yetki: disclosure:view)                       */
/* ------------------------------------------------------------------ */

export type DisclosureReportRow = {
    userId: number;
    fullName: string;
    email: string;
    company: string | null;
    jobTitle: string | null;
    /** Güncel sürümü okuduğu an (ISO); okumadıysa null */
    acknowledgedAt: string | null;
    ipAddress: string | null;
    /** Güncel sürümü okumadıysa: daha önce okuduğu en son sürüm */
    previousVersion: string | null;
};

export type DisclosureReport = {
    version: string;
    title: string;
    draft: boolean;
    rows: DisclosureReportRow[];
};

export async function fetchDisclosureReport(): Promise<DisclosureReport> {
    return apiFetch<DisclosureReport>("/disclosure/report", { cache: "no-store" });
}

/** "01.12.2026 15:40" */
export function formatDisclosureDate(iso: string): string {
    return new Date(iso).toLocaleString("tr-TR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

/** Listeyi .xlsx olarak indirir (kütüphane yalnızca indirirken yüklenir) */
export async function downloadDisclosureExcel(
    report: DisclosureReport,
    rows: DisclosureReportRow[],
): Promise<void> {
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Aydınlatma kayıtları", {
        views: [{ state: "frozen", ySplit: 1 }],
    });
    sheet.columns = [
        { header: "Ad Soyad", width: 28 },
        { header: "E-posta", width: 34 },
        { header: "Firma", width: 22 },
        { header: "Unvan", width: 26 },
        { header: "Durum", width: 12 },
        { header: "Okuma tarihi", width: 18 },
        { header: "IP adresi", width: 18 },
        { header: "Önceki sürüm", width: 22 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const r of rows) {
        sheet.addRow([
            r.fullName,
            r.email,
            r.company ?? "",
            r.jobTitle ?? "",
            r.acknowledgedAt ? "Okudu" : "Okumadı",
            r.acknowledgedAt ? formatDisclosureDate(r.acknowledgedAt) : "",
            r.ipAddress ?? "",
            r.previousVersion ?? "",
        ]);
    }
    sheet.addRow([]);
    sheet.addRow([`Metin: ${report.title}`]);
    sheet.addRow([`Sürüm: ${report.version}`]);
    sheet.addRow([`Rapor tarihi: ${formatDisclosureDate(new Date().toISOString())}`]);

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `aydinlatma-kayitlari-${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}