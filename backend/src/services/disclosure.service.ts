import { createHash } from "node:crypto";

import { prisma } from "../config/env.js";
import { DISCLOSURE } from "../content/disclosure.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";

export type DisclosureStatus = {
    disclosure: {
        version: string;
        title: string;
        draft: boolean;
        body: string;
    };
    /** Kişinin bu sürümü okuduğu an (ISO); okumadıysa null */
    acknowledgedAt: string | null;
};

/** Gösterilen metnin özeti: kayıtta tam olarak hangi metnin okunduğunu kanıtlar */
function contentHash(): string {
    return createHash("sha256")
        .update(`${DISCLOSURE.version}\n${DISCLOSURE.title}\n${DISCLOSURE.body}`)
        .digest("hex");
}

/** Aydınlatma kayıtları sayfasındaki satır: aktif her kişi, güncel sürümü okudu mu */
export type DisclosureReportRow = {
    userId: number;
    fullName: string;
    email: string;
    company: string | null;
    jobTitle: string | null;
    /** Güncel sürümü okuduğu an (ISO); okumadıysa null */
    acknowledgedAt: string | null;
    ipAddress: string | null;
    /** Güncel sürümü okumadıysa: daha önce okuduğu en son sürüm (varsa) */
    previousVersion: string | null;
};

export type DisclosureReport = {
    version: string;
    title: string;
    draft: boolean;
    rows: DisclosureReportRow[];
};

export class DisclosureService {
    async getStatus(userId: number): Promise<DisclosureStatus> {
        const row = await prisma.disclosureAcknowledgement.findUnique({
            where: { userId_version: { userId, version: DISCLOSURE.version } },
            select: { createdAt: true },
        });
        return {
            disclosure: {
                version: DISCLOSURE.version,
                title: DISCLOSURE.title,
                draft: DISCLOSURE.draft,
                body: DISCLOSURE.body,
            },
            acknowledgedAt: row?.createdAt.toISOString() ?? null,
        };
    }

    /**
     * "Okudum ve anladım" kaydı. Kişinin gördüğü sürüm güncel değilse
     * (bu arada metin değişmişse) kabul edilmez; ekran yeni metni yükler.
     * Aynı sürüm ikinci kez gönderilirse ilk kayıt korunur.
     */
    async acknowledge(
        userId: number,
        version: unknown,
        meta: { ipAddress?: string; userAgent?: string },
    ): Promise<DisclosureStatus> {
        if (version !== DISCLOSURE.version) {
            throw new AppError("Aydınlatma metni güncellendi. Lütfen yeni metni okuyun.", {
                statusCode: HTTP_STATUS.CONFLICT,
                code: "DISCLOSURE_VERSION_CHANGED",
            });
        }

        await prisma.disclosureAcknowledgement.upsert({
            where: { userId_version: { userId, version: DISCLOSURE.version } },
            create: {
                userId,
                version: DISCLOSURE.version,
                contentHash: contentHash(),
                ipAddress: meta.ipAddress ?? null,
                userAgent: meta.userAgent?.slice(0, 500) ?? null,
            },
            update: {},
        });

        return this.getStatus(userId);
    }

    /**
     * Aydınlatma kayıtları sayfası: sisteme girebilen herkes ve güncel sürümü
     * okuyup okumadığı. Okumayanlar önce, sonra ada göre.
     */
    async getReport(): Promise<DisclosureReport> {
        const users = await prisma.user.findMany({
            where: { isActive: true },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                profile: {
                    select: {
                        company: { select: { name: true } },
                        jobTitle: { select: { nameTr: true } },
                    },
                },
                disclosureAcknowledgements: {
                    orderBy: { createdAt: "desc" },
                    select: { version: true, createdAt: true, ipAddress: true },
                },
            },
        });

        const rows: DisclosureReportRow[] = users.map((u) => {
            const current = u.disclosureAcknowledgements.find((a) => a.version === DISCLOSURE.version);
            const previous = current ? undefined : u.disclosureAcknowledgements[0];
            return {
                userId: u.id,
                fullName: `${u.firstName} ${u.lastName}`.trim(),
                email: u.email,
                company: u.profile?.company?.name ?? null,
                jobTitle: u.profile?.jobTitle?.nameTr ?? null,
                acknowledgedAt: current?.createdAt.toISOString() ?? null,
                ipAddress: current?.ipAddress ?? null,
                previousVersion: previous?.version ?? null,
            };
        });

        rows.sort((a, b) => {
            if (!a.acknowledgedAt !== !b.acknowledgedAt) return a.acknowledgedAt ? -1 : 1;
            return a.fullName.localeCompare(b.fullName, "tr-TR");
        });

        return {
            version: DISCLOSURE.version,
            title: DISCLOSURE.title,
            draft: DISCLOSURE.draft,
            rows,
        };
    }
}

export const disclosureService = new DisclosureService();