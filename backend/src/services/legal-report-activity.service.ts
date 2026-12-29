import { randomUUID } from "node:crypto";

import { prisma } from "../config/env.js";
import { LEGAL_REPORT_SOURCE } from "../repositories/osgb-report-activity.repository.js";
import type { LegalActor, LegalCaseDetail } from "../types/legal.js";
import { toDateOnly, todayInIstanbul } from "../utils/istanbul-date.js";
import {
    fieldText,
    legalCaseChanges,
    legalCaseHeader,
    recordText,
    type LegalActivityDetails,
    type LegalChange,
    type LegalChangeAction,
} from "../utils/legal-report-html.js";

type Pending = { id: number; activityType: string | null; details: LegalActivityDetails };

/**
 * Avukatın Hukuki Dosyalar'da ve Özel Dosyalar'da yaptıklarını kendi günlük raporuna yazar
 * (ExternalReportActivity). Rapor gidene kadar "Günlük Raporum"da önizlenir,
 * gönderimde rapora eklenip ona bağlanır. Aynı kayıt rapor gitmeden yeniden
 * değişirse yeni madde açılmaz, maddenin son hali yazılır.
 *
 * Yazılmayanlar: avukat listesinde olmayan kişilerin yaptıkları,
 * Excel'den yükleme ve Alacak Takibi.
 */
export class LegalReportActivityService {
    /** before boşsa dosya eklendi, after boşsa kaldırıldı. Hata, yapılan işlemi bozmaz. */
    async record(actor: LegalActor, before: LegalCaseDetail | null, after: LegalCaseDetail | null): Promise<void> {
        const item = after ?? before;
        if (!item) return;
        try {
            const lawyer = await prisma.legalLawyer.findFirst({
                where: { userId: actor.id, isActive: true },
                select: { id: true },
            });
            if (lawyer) await this.save(actor.id, item, before, after);
        } catch (error) {
            console.error("Hukuki dosya hareketi günlük rapora yazılamadı:", error);
        }
    }

    private async save(
        userId: number,
        item: LegalCaseDetail,
        before: LegalCaseDetail | null,
        after: LegalCaseDetail | null,
    ): Promise<void> {
        const pending = (await this.pendingOf(userId)).filter((row) => row.details.caseId === item.id);
        const caseKey = `case:${item.id}`;
        const isNew = pending.some((row) => row.details.key === caseKey && row.activityType === "CREATED");

        if (!before) {
            await this.insert(userId, item, { key: caseKey, action: "CREATED", name: "Dosya", to: "" }, "Yeni dosya eklendi");
            return;
        }
        if (!after) {
            // Rapora girmemiş ara işlemlerin anlamı kalmaz
            await this.remove(pending);
            if (!isNew) {
                await this.insert(userId, item, { key: caseKey, action: "DELETED", name: "Dosya", to: "" }, "Dosya kaldırıldı");
            }
            return;
        }

        for (const change of legalCaseChanges(before, after)) {
            // Yeni eklenen dosyanın alanları altındaki dosya bilgilerinde son haliyle yazar
            if (isNew && change.isField) continue;
            await this.apply(userId, after, change, pending.find((row) => row.details.key === change.key));
        }
    }

    private async apply(userId: number, item: LegalCaseDetail, change: LegalChange, row: Pending | undefined): Promise<void> {
        if (!row) return this.insert(userId, item, change, textOf(change, change.action, change.from));

        const wasCreated = row.activityType === "CREATED";
        // Aynı gün eklenip silinen ya da eski haline döndürülen kayıtta yazacak bir şey yok
        if (wasCreated ? change.action === "DELETED" : change.action === "UPDATED" && row.details.from === change.to) {
            return this.remove([row]);
        }
        const action = wasCreated ? "CREATED" : change.action;
        await prisma.externalReportActivity.updateMany({
            // O sırada rapora giren madde değişmez
            where: { id: row.id, reportId: null },
            data: { note: textOf(change, action, row.details.from), activityType: action },
        });
    }

    private async pendingOf(userId: number): Promise<Pending[]> {
        const rows = await prisma.externalReportActivity.findMany({
            where: { source: LEGAL_REPORT_SOURCE, userId, reportId: null },
            select: { id: true, activityType: true, details: true },
        });
        return rows.map((row) => ({ ...row, details: row.details as LegalActivityDetails }));
    }

    private async insert(userId: number, item: LegalCaseDetail, change: LegalChange, note: string): Promise<void> {
        const { title, info } = legalCaseHeader(item);
        const details: LegalActivityDetails = {
            caseId: item.id,
            isPrivate: item.isPrivate,
            key: change.key,
            info,
            from: change.from,
        };
        await prisma.externalReportActivity.create({
            data: {
                source: LEGAL_REPORT_SOURCE,
                sourceId: `${item.id}:${change.key}:${randomUUID()}`,
                userId,
                companyName: title,
                note,
                activityType: change.action,
                details,
                activityAt: new Date(),
                reportDate: toDateOnly(todayInIstanbul()),
            },
        });
    }

    private async remove(rows: Pending[]): Promise<void> {
        if (rows.length === 0) return;
        await prisma.externalReportActivity.deleteMany({
            where: { id: { in: rows.map((row) => row.id) }, reportId: null },
        });
    }
}

function textOf(change: LegalChange, action: LegalChangeAction, from: string | undefined): string {
    return change.isField
        ? fieldText(change.name, from ?? "boş", change.to)
        : recordText(change.name, action, change.to, from);
}
