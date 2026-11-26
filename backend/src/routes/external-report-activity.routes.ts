import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { prisma } from "../config/env.js";
import {
    collectPermissions,
    PERMISSION_SOURCES,
} from "../utils/effective-permissions.js";

export const externalReportActivityRouter = Router();

const activitySchema = z.object({
    sourceId: z.string().trim().min(1).max(100),
    authorEmail: z.email().trim().toLowerCase(),
    companyName: z.string().min(1).max(1000),
    note: z.string().min(1).max(50000),
    activityAt: z.iso.datetime({ offset: true }),
    sourceUpdatedAt: z.iso.datetime({ offset: true }),
});

function isValidApiKey(received: string): boolean {
    const expected = process.env.TESVIK_INTEGRATION_API_KEY;

    if (!expected || !received) return false;

    const a = Buffer.from(received);
    const b = Buffer.from(expected);

    return a.length === b.length && timingSafeEqual(a, b);
}

function getReportDate(date: Date): Date {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(date);

    const year = parts.find((p) => p.type === "year")!.value;
    const month = parts.find((p) => p.type === "month")!.value;
    const day = parts.find((p) => p.type === "day")!.value;

    return new Date(`${year}-${month}-${day}T00:00:00.000Z`);
}

externalReportActivityRouter.post(
    "/tesvik/company-note",
    async (req, res, next) => {
        try {
            // Entegrasyon API anahtarını doğrula.
            if (!isValidApiKey(req.get("x-integration-key") ?? "")) {
                return res.status(401).json({
                    success: false,
                    message: "Unauthorized integration request",
                });
            }

            // Gelen veriyi doğrula.
            const parsed = activitySchema.safeParse(req.body);

            if (!parsed.success) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid activity data",
                });
            }

            const data = parsed.data;

            const activityAt = new Date(data.activityAt);
            const sourceUpdatedAt = new Date(data.sourceUpdatedAt);

            if (sourceUpdatedAt < activityAt) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid activity timestamps",
                });
            }

            // Teşvik personelini Kokpit'te e-posta ile eşleştir.
            const users = await prisma.user.findMany({
                where: {
                    email: {
                        equals: data.authorEmail,
                        mode: "insensitive",
                    },
                    isActive: true,
                },
                select: {
                    id: true,
                    ...PERMISSION_SOURCES,
                },
                take: 2,
            });

            if (users.length !== 1) {
                return res.status(422).json({
                    success: false,
                    message: "Active user match not found or ambiguous",
                });
            }

            const user = users[0];

            // Kokpit'in mevcut yetkilendirme sistemini kullan.
            const canWriteReport =
                collectPermissions(user).includes("my-report:write");

            if (!canWriteReport) {
                return res.status(403).json({
                    success: false,
                    message: "User cannot write daily reports",
                });
            }

            const source = "TESVIK_AKKAS";

            // Yeni firma notu ise kayıt oluştur.
            const inserted = await prisma.externalReportActivity.createMany({
                data: [
                    {
                        source,
                        sourceId: data.sourceId,
                        userId: user.id,
                        companyName: data.companyName,
                        note: data.note,
                        activityAt,
                        sourceUpdatedAt,
                        reportDate: getReportDate(sourceUpdatedAt),
                    },
                ],
                skipDuplicates: true,
            });

            if (inserted.count > 0) {
                return res.status(201).json({
                    success: true,
                    duplicate: false,
                    updated: false,
                    action: "CREATED",
                });
            }

            // Mevcut notu bul ve eşzamanlı güncellemeleri kontrol et.
            for (let attempt = 0; attempt < 5; attempt++) {
                const existing =
                    await prisma.externalReportActivity.findUnique({
                        where: {
                            source_sourceId: {
                                source,
                                sourceId: data.sourceId,
                            },
                        },
                    });

                if (!existing) {
                    return res.status(409).json({
                        success: false,
                        message: "Activity not found, retry request",
                    });
                }

                // Notun yanlış personelin raporuna taşınmasını engelle.
                if (existing.userId !== user.id) {
                    return res.status(409).json({
                        success: false,
                        message: "Activity owner mismatch",
                    });
                }

                const previousVersion =
                    existing.sourceUpdatedAt ?? existing.activityAt;

                // Eski tarihli veri güncel notun üzerine yazılmasın.
                if (
                    sourceUpdatedAt.getTime() <
                    previousVersion.getTime()
                ) {
                    return res.status(200).json({
                        success: true,
                        duplicate: false,
                        updated: false,
                        action: "STALE_IGNORED",
                    });
                }

                // Aynı sürüm tekrar geldiyse mükerrer kayıt oluşturma.
                if (
                    sourceUpdatedAt.getTime() ===
                    previousVersion.getTime()
                ) {
                    if (
                        existing.note !== data.note ||
                        existing.companyName !== data.companyName
                    ) {
                        return res.status(409).json({
                            success: false,
                            message: "Conflicting activity version",
                        });
                    }

                    return res.status(200).json({
                        success: true,
                        duplicate: true,
                        updated: false,
                        action: "DUPLICATE",
                    });
                }

                // Yalnızca daha güncel sürümü kaydet.
                const updated =
                    await prisma.externalReportActivity.updateMany({
                        where: {
                            id: existing.id,
                            sourceUpdatedAt: existing.sourceUpdatedAt,
                            reportId: existing.reportId,
                            updatedAt: existing.updatedAt,
                        },
                        data: {
                            companyName: data.companyName,
                            note: data.note,
                            sourceUpdatedAt,
                            activityAt: sourceUpdatedAt,
                            reportDate: getReportDate(sourceUpdatedAt),

                            // Güncellenen not yeniden raporlanabilir.
                            reportId: null,
                        },
                    });

                if (updated.count === 1) {
                    return res.status(200).json({
                        success: true,
                        duplicate: false,
                        updated: true,
                        action: "UPDATED",
                    });
                }
            }

            return res.status(409).json({
                success: false,
                message: "Concurrent update, retry request",
            });
        } catch (error) {
            next(error);
        }
    },
);