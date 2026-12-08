import { prisma } from "../config/env.js";

import type {
  PdksEventType,
  PdksLocationStatus,
  Prisma,
} from "../generated/prisma/client.js";
import { findCsysUserIds } from "../utils/csys-users.js";

type PdksTransaction = Prisma.TransactionClient;

type PdksDatabase = typeof prisma | PdksTransaction;

const shiftSelect = {
  shiftName: true,
  shiftStartTime: true,
  shiftEndTime: true,
  shiftDailyMinutes: true,
} as const;

export class PdksRepository {
  // Kullanıcının aktif mesaisini bul
  // Transaction verilirse sorgu aynı transaction içinde çalışır
  findActiveSession(
    userId: number,
    tx: PdksDatabase = prisma,
  ) {
    return tx.pdksWorkSession.findFirst({
      where: {
        userId,
        status: "ACTIVE",
        endedAt: null,
      },
      include: {
        events: {
          orderBy: [
            { occurredAt: "asc" },
            { id: "asc" },
          ],
        },
      },
      orderBy: {
        startedAt: "desc",
      },
    });
  }

  // Yeni mesai oluştur ve CLOCK_IN hareketini kaydet
  createSession(
    userId: number,
    now: Date,
    tx: PdksDatabase = prisma,
    locationStatus?: PdksLocationStatus,
    isRemote = false,
    coordinates?: { latitude: number; longitude: number },
  ) {
    return tx.pdksWorkSession.create({
      data: {
        userId,
        isRemote,
        startedAt: now,
        status: "ACTIVE",
        events: {
          create: {
            type: "CLOCK_IN",
            occurredAt: now,
            ...(locationStatus !== undefined ? { locationStatus } : {}),
            ...coordinates,
          },
        },
      },
      include: {
        events: true,
      },
    });
  }

  updatePresence(
    sessionId: number,
    data: Pick<Prisma.PdksWorkSessionUpdateInput, "presenceRequestedAt" | "presenceConfirmedAt" | "missedPresenceRequests">,
    tx: PdksTransaction,
  ) {
    return tx.pdksWorkSession.update({ where: { id: sessionId }, data });
  }

  // Giriş, çıkış ve mola hareketlerini kaydet
  createEvent(
    sessionId: number,
    type: PdksEventType,
    now: Date,
    tx: PdksDatabase = prisma,
  ) {
    return tx.pdksEvent.create({
      data: {
        sessionId,
        type,
        occurredAt: now,
      },
    });
  }

  // Mesaiyi tamamla ve CLOCK_OUT hareketini kaydet
  completeSession(
    sessionId: number,
    now: Date,
    tx: PdksDatabase = prisma,
    locationStatus?: PdksLocationStatus,
    coordinates?: { latitude: number; longitude: number },
  ) {
    return tx.pdksWorkSession.update({
      where: {
        id: sessionId,
      },
      data: {
        endedAt: now,
        status: "COMPLETED",
        events: {
          create: {
            type: "CLOCK_OUT",
            occurredAt: now,
            ...(locationStatus !== undefined ? { locationStatus } : {}),
            ...coordinates,
          },
        },
      },
      include: {
        events: {
          orderBy: [
            { occurredAt: "asc" },
            { id: "asc" },
          ],
        },
      },
    });
  }

  // Belirli tarih aralığıyla kesişen mesaileri getir
  // Gece yarısını aşan mesaileri de kapsar
  findSessionsByDateRange(
    userId: number,
    start: Date,
    end: Date,
  ) {
    return prisma.pdksWorkSession.findMany({
      where: {
        userId,
        startedAt: {
          lt: end,
        },
        OR: [
          { endedAt: null },
          { endedAt: { gt: start } },
        ],
      },
      include: {
        events: {
          orderBy: [
            { occurredAt: "asc" },
            { id: "asc" },
          ],
        },
      },
      orderBy: [
        { startedAt: "asc" },
        { id: "asc" },
      ],
    });
  }

  // Kişi kartındaki mesai / vardiya bilgisi
  findShift(userId: number, tx: PdksDatabase = prisma) {
    return tx.personnelProfile.findUnique({
      where: { userId },
      select: shiftSelect,
    });
  }

  // Tüm kişilerin mesai / vardiya bilgisi (sadece girilmiş olanlar)
  findShifts() {
    return prisma.personnelProfile.findMany({
      where: {
        OR: [
          { shiftStartTime: { not: null } },
          { shiftEndTime: { not: null } },
          { shiftDailyMinutes: { not: null } },
          { shiftName: { not: null } },
        ],
      },
      select: { userId: true, ...shiftSelect },
    });
  }

  // Kullanıcının günlük hedef çalışma süresini getir
  // Özel ayar bulunmazsa 480 dakika (8 saat)
  async getDailyTargetMinutes(
    userId: number,
  ): Promise<number> {
    const schedule = await prisma.pdksWorkSchedule.findUnique({
      where: {
        userId,
      },
      select: {
        dailyTargetMinutes: true,
      },
    });

    return schedule?.dailyTargetMinutes ?? 480;
  }

  // Kullanıcının geçmiş mesai kayıtlarını getir
  findHistory(
    userId: number,
    take = 30,
    skip = 0,
  ) {
    return prisma.pdksWorkSession.findMany({
      where: {
        userId,
      },
      include: {
        events: {
          orderBy: [
            { occurredAt: "asc" },
            { id: "asc" },
          ],
        },
      },
      orderBy: [
        { startedAt: "desc" },
        { id: "desc" },
      ],
      take,
      skip,
    });
  }

  // Geçmiş kayıtların toplam sayısını getir
  countHistory(userId: number) {
    return prisma.pdksWorkSession.count({
      where: {
        userId,
      },
    });
  }

  // Kullanıcı bazında transaction kilidi
  // Aynı kullanıcının eşzamanlı işlemlerini sıraya alır
  async withUserLock<T>(
    userId: number,
    operation: (tx: PdksTransaction) => Promise<T>,
  ): Promise<T> {
    return prisma.$transaction(async (tx) => {
      const users = await tx.$queryRaw<
        Array<{ id: number }>
      >`
        SELECT "id"
        FROM "User"
        WHERE "id" = ${userId}
        FOR UPDATE
      `;

      if (users.length === 0) {
        throw new Error(
          "PDKS kullanıcısı bulunamadı.",
        );
      }

      return operation(tx);
    });
  }

  // Admin: Sistemdeki aktif kullanıcıları listele
  // Yalnızca ÇSYS izni verilmiş aktif kişiler (utils/csys-users.ts)
  async findAdminEmployees() {
    const csysUserIds = await findCsysUserIds();
    return prisma.user.findMany({
      where: {
        isActive: true,
        id: { in: [...csysUserIds] },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        teamMemberships: { select: { team: { select: { name: true } } } },
        managedTeams: { select: { name: true } },      },
      orderBy: [
        { firstName: "asc" },
        { lastName: "asc" },
      ],
    });
  }

  // Admin: Belirtilen tarihle kesişen tüm personel mesailerini getir
  // Gece yarısını aşan mesaileri de kapsar
  findAdminSessionsByDateRange(
    start: Date,
    end: Date,
  ) {
    return prisma.pdksWorkSession.findMany({
      where: {
        startedAt: {
          lt: end,
        },
        OR: [
          { endedAt: null },
          { endedAt: { gt: start } },
        ],
      },
      include: {
        events: {
          orderBy: [
            { occurredAt: "asc" },
            { id: "asc" },
          ],
        },
      },
      orderBy: [
        { startedAt: "asc" },
        { id: "asc" },
      ],
    });
  }
}