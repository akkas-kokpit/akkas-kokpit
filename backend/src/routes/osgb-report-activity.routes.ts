import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { OSGB_SOURCE } from "../repositories/osgb-report-activity.repository.js";
import {
    collectPermissions,
    PERMISSION_SOURCES,
} from "../utils/effective-permissions.js";

/**
 * OSGB Akkaş → Kokpit entegrasyonu. OSGB tarafı (outbox gönderici işi)
 * tamamlanan ziyaretleri, not ve iletişim bilgisi değişikliklerini olay
 * olarak buraya gönderir; olay, işlemi yapanın günlük raporuna düşer.
 * Teşvik entegrasyonu (external-report-activity.routes.ts) ile aynı yapıdadır
 * ama kendi anahtarını kullanır.
 */
export const osgbReportActivityRouter = Router();

function isValidApiKey(received: string): boolean {
    const expected = process.env.OSGB_INTEGRATION_API_KEY;

    if (!expected || !received) return false;

    const a = Buffer.from(received);
    const b = Buffer.from(expected);

    return a.length === b.length && timingSafeEqual(a, b);
}

/** Olayın İstanbul saatine göre günü (raporun tarihi) */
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

const optionalText = (max: number) =>
    z.string().trim().max(max).nullish();

const osgbVisitSchema = z.object({
    description: optionalText(5000),
    visitDate: z.iso.date().nullish(),
    startTime: optionalText(10),
    endTime: optionalText(10),
    status: optionalText(100),
    doctor: optionalText(300),
    isPersonal: z.boolean().nullish(),
    visitedBy: optionalText(300),
    visitType: optionalText(100),
    recordedBy: optionalText(300),
});

const osgbNoteSchema = z.object({
    text: z.string().trim().min(1).max(50000),
});

const osgbContactSchema = z.object({
    fullName: z.string().trim().min(1).max(300),
    title: optionalText(300),
    phone: optionalText(50),
    email: optionalText(300),
});

const osgbBaseSchema = z.object({
    /** OSGB tarafındaki olayın (outbox satırının) kimliği; her olay bir kez kaydedilir */
    eventId: z.string().trim().min(1).max(100),
    /** İşlemi yapan kullanıcının OSGB giriş kullanıcı adı; olay onun raporuna düşer */
    actorUsername: z.string().trim().min(1).max(100),
    companyName: z.string().trim().min(1).max(1000),
    occurredAt: z.iso.datetime({ offset: true }),
});

const osgbActivitySchema = z.union([
    osgbBaseSchema.extend({
        eventType: z.literal("VISIT_COMPLETED"),
        visit: osgbVisitSchema,
    }),
    osgbBaseSchema.extend({
        eventType: z.enum(["NOTE_CREATED", "NOTE_UPDATED", "NOTE_DELETED"]),
        note: osgbNoteSchema,
    }),
    osgbBaseSchema.extend({
        eventType: z.enum([
            "CONTACT_CREATED",
            "CONTACT_UPDATED",
            "CONTACT_DELETED",
        ]),
        contact: osgbContactSchema,
    }),
]);

osgbReportActivityRouter.post(
    "/osgb/activity",
    async (req, res, next) => {
        try {
            // Entegrasyon API anahtarını doğrula (Teşvik'ten ayrı anahtar).
            if (
                !isValidApiKey(req.get("x-integration-key") ?? "")
            ) {
                return res.status(401).json({
                    success: false,
                    message: "Unauthorized integration request",
                });
            }

            const parsed = osgbActivitySchema.safeParse(req.body);

            if (!parsed.success) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid activity data",
                });
            }

            const data = parsed.data;
            const occurredAt = new Date(data.occurredAt);

            // OSGB kullanıcısını Kokpit'te, kişi kartındaki "OSGB kullanıcı adı" ile eşleştir.
            const users = await prisma.user.findMany({
                where: {
                    osgbUsername: {
                        equals: data.actorUsername,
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
                    message: "No active Kokpit user with this OSGB username",
                });
            }

            const user = users[0];

            if (!collectPermissions(user).includes("my-report:write")) {
                return res.status(403).json({
                    success: false,
                    message: "User cannot write daily reports",
                });
            }

            // Olayın asıl içeriği: ziyaret açıklaması, not metni ya da kişi adı.
            let details: Prisma.InputJsonValue;
            let note: string;

            if ("visit" in data) {
                details = data.visit;
                note = data.visit.description || "Ziyaret tamamlandı";
            } else if ("note" in data) {
                details = data.note;
                note = data.note.text;
            } else {
                details = data.contact;
                note = data.contact.fullName;
            }

            // Olaylar değişmez: aynı eventId ikinci kez gelirse yok sayılır.
            const inserted = await prisma.externalReportActivity.createMany({
                data: [
                    {
                        source: OSGB_SOURCE,
                        sourceId: data.eventId,
                        userId: user.id,
                        companyName: data.companyName,
                        note,
                        activityType: data.eventType,
                        details,
                        activityAt: occurredAt,
                        sourceUpdatedAt: occurredAt,
                        reportDate: getReportDate(occurredAt),
                    },
                ],
                skipDuplicates: true,
            });

            if (inserted.count > 0) {
                return res.status(201).json({
                    success: true,
                    duplicate: false,
                    action: "CREATED",
                });
            }

            return res.status(200).json({
                success: true,
                duplicate: true,
                action: "DUPLICATE",
            });
        } catch (error) {
            next(error);
        }
    },
);
