import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { isBirthdayOn } from "../utils/birthday.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import type { ChatService } from "./chat.service.js";

/** Kutlama mesajı sınırı; ekrandaki sayaçla aynı (frontend/lib/birthday.ts) */
export const BIRTHDAY_MESSAGE_MAX_LENGTH = 300;

export type BirthdayPerson = {
    id: number;
    fullName: string;
    /** Bakan kişi bu yıl kutladı mı */
    wished: boolean;
};

/**
 * Çalışanlar birbirinin doğum gününü görsün mü. Kişisel veri olduğu için
 * varsayılan kapalı; açmak için .env: BIRTHDAY_WISHES=on
 */
export function birthdayWishesEnabled(): boolean {
    return process.env.BIRTHDAY_WISHES === "on";
}

/**
 * "Bugün doğum günü olanlar" ve tek dokunuşla kutlama. Mesaj KİS'te birebir
 * sohbete düşer. Yalnız ad soyad verilir; doğum tarihi ve yaş hiç gönderilmez.
 * Profilim'den "Doğum günüm görünmesin" diyenler listede yer almaz.
 */
export class BirthdayWishService {
    constructor(private readonly chatService: ChatService) {}

    async today(viewerId: number): Promise<BirthdayPerson[]> {
        if (!birthdayWishesEnabled()) return [];
        const day = todayInIstanbul();
        const profiles = await prisma.personnelProfile.findMany({
            where: {
                birthDate: { not: null },
                birthdayHidden: false,
                userId: { not: viewerId },
                user: { isActive: true },
            },
            select: { userId: true, birthDate: true },
        });
        const ids = new Set(
            profiles.filter((row) => isBirthdayOn(row.birthDate, day)).map((row) => row.userId),
        );
        if (ids.size === 0) return [];

        // KİS'i kullanamayan kişiye yazılamadığı için listede de görünmez
        const [people, wishes] = await Promise.all([
            this.chatService.people(viewerId),
            prisma.birthdayWish.findMany({
                where: { senderId: viewerId, recipientId: { in: [...ids] }, year: yearOf(day) },
                select: { recipientId: true },
            }),
        ]);
        const wished = new Set(wishes.map((row) => row.recipientId));
        return people
            .filter((person) => ids.has(person.id))
            .map(({ id, fullName }) => ({ id, fullName, wished: wished.has(id) }));
    }

    async wish(senderId: number, recipientId: number, message: string): Promise<void> {
        const person = (await this.today(senderId)).find((item) => item.id === recipientId);
        if (!person) {
            throw new AppError("Bu kişi bugün kutlanamıyor.", {
                statusCode: HTTP_STATUS.NOT_FOUND,
                code: "BIRTHDAY_NOT_FOUND",
            });
        }

        // Önce kayıt: iki kez basılsa da mesaj bir kez gider
        const key = { senderId, recipientId, year: yearOf(todayInIstanbul()) };
        const created = await prisma.birthdayWish.createMany({ data: key, skipDuplicates: true });
        if (created.count === 0) return;

        try {
            const conversation = await this.chatService.openDirect(senderId, recipientId);
            await this.chatService.send(senderId, conversation.id, message, [], {
                replyToId: null,
                voice: false,
                voiceDurationSec: null,
            });
        } catch (error) {
            // Mesaj gitmediyse kişi yeniden deneyebilsin
            await prisma.birthdayWish.deleteMany({ where: key });
            throw error;
        }
    }
}

const yearOf = (day: string) => Number(day.slice(0, 4));
