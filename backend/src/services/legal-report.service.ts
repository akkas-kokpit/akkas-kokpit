import { LegalRepository } from "../repositories/legal.repository.js";
import { buildLegalReportHtml, type LegalActivityDetails } from "../utils/legal-report-html.js";
import { toCaseDetail } from "./legal.service.js";

const repository = new LegalRepository();

/** Günlük rapora eklenen hukuk bölümü: yapılan işlemler ve dosyaların şu anki bütün bilgileri */
export async function legalReportHtml(
    activities: Parameters<typeof buildLegalReportHtml>[0],
    reportDate: Date,
): Promise<string> {
    const privateById = new Map(
        activities.map((item) => {
            const { caseId, isPrivate } = item.details as LegalActivityDetails;
            return [caseId, isPrivate];
        }),
    );
    // Yetki aranmaz: yalnızca kişinin kendi işlem yaptığı dosyalar
    const rows = await Promise.all(
        [...privateById].map(([id, isPrivate]) => repository.findCase({ id: 0, viewAll: true, isPrivate }, id)),
    );
    return buildLegalReportHtml(
        activities,
        rows.flatMap((row) => (row ? [toCaseDetail(row)] : [])),
        reportDate,
    );
}
