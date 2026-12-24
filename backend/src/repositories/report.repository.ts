import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

const personSelect = { id: true, firstName: true, lastName: true } as const;
const vehicleSelect = { id: true, plate: true, brandModel: true } as const;

const usageInclude = {
  user: { select: personSelect },
  endedBy: { select: personSelect },
  lentFrom: { select: { user: { select: personSelect } } },
  // Atamanın ilave kişileri (araçla birlikte gidenler). Çıkarılanlar da gelir:
  // removedAt dolu, o ana kadar araçtaydılar.
  passengers: {
    select: { user: { select: personSelect }, removedAt: true },
    orderBy: { user: { firstName: "asc" } },
  },
} satisfies Prisma.VehicleAssignmentInclude;

const cancelledInclude = {
  vehicle: { select: vehicleSelect },
  user: { select: personSelect },
  cancelledBy: { select: personSelect },
} satisfies Prisma.VehicleAssignmentInclude;

const eventInclude = {
  actor: { select: personSelect },
  assignment: {
    select: {
      kind: true,
      resumedFromId: true,
      vehicle: { select: { ...vehicleSelect, usageType: true } },
      user: { select: personSelect },
    },
  },
} satisfies Prisma.AssignmentEventInclude;

const managerNoteEventInclude = {
  actor: { select: personSelect },
  assignment: {
    select: {
      vehicle: { select: vehicleSelect },
      user: { select: personSelect },
    },
  },
} satisfies Prisma.DailyVehicleManagerNoteHistoryInclude;

const noteHistoryInclude = {
  actor: { select: personSelect },
  assignment: {
    select: {
      id: true,
      kind: true,
      startedAt: true,
      endedAt: true,
      user: { select: personSelect },
    },
  },
} satisfies Prisma.DailyVehicleManagerNoteHistoryInclude;

export type NoteHistoryRecord =
  Prisma.DailyVehicleManagerNoteHistoryGetPayload<{
    include: typeof noteHistoryInclude;
  }>;

export type ManagerNoteEventRecord =
  Prisma.DailyVehicleManagerNoteHistoryGetPayload<{
    include: typeof managerNoteEventInclude;
  }>;

export type UsageRecord = Prisma.VehicleAssignmentGetPayload<{
  include: typeof usageInclude;
}>;

export type CancelledRecord = Prisma.VehicleAssignmentGetPayload<{
  include: typeof cancelledInclude;
}>;

export type EventRecord = Prisma.AssignmentEventGetPayload<{
  include: typeof eventInclude;
}>;

/** [from, to) ile kesişen zaman aralığı */
function overlaps(from: Date, to: Date): Prisma.VehicleAssignmentWhereInput {
  return {
    startedAt: { lt: to },
    OR: [{ endedAt: null }, { endedAt: { gt: from } }],
  };
}

export class ReportRepository {
  findVehicles() {
    return prisma.vehicle.findMany({
      select: { ...vehicleSelect, usageType: true, isActive: true },
      orderBy: { plate: "asc" },
    });
  }

  /** Aralıkta gerçekleşen ya da planlanan kullanımlar (iptaller hariç) */
  findUsage(from: Date, to: Date): Promise<UsageRecord[]> {
    return prisma.vehicleAssignment.findMany({
      where: { cancelledAt: null, ...overlaps(from, to) },
      include: usageInclude,
      orderBy: { startedAt: "asc" },
    });
  }

  findCancelled(from: Date, to: Date): Promise<CancelledRecord[]> {
    return prisma.vehicleAssignment.findMany({
      where: {
        cancelledAt: { not: null },
        resumedFromId: null,
        ...overlaps(from, to),
      },
      include: cancelledInclude,
      orderBy: { startedAt: "asc" },
    });
  }
  
  /**
   * Bir günün şirket aracıyla girilen kayıtları (açıklama / bölge sütunu için).
   * Şahsi araç ve toplu taşıma kayıtları ayrı gelir (findOwnTransportEntries).
   */
  async findEntries(entryDate: Date) {
    const entries = await prisma.dailyEntry.findMany({
      where: { entryDate, vehicleId: { not: null } },
      select: { userId: true, vehicleId: true, type: true, description: true },
      orderBy: { createdAt: "asc" },
    });

    return entries.map((entry) => ({ ...entry, vehicleId: entry.vehicleId! }));
  }

  /** Gün aralığında (iki uç dahil) şahsi araç ya da toplu taşımayla girilen kayıtlar */
  findOwnTransportEntries(firstDay: Date, lastDay: Date) {
    return prisma.dailyEntry.findMany({
      where: {
        entryDate: { gte: firstDay, lte: lastDay },
        transportMode: { not: "COMPANY_VEHICLE" },
      },
      select: {
        entryDate: true,
        transportMode: true,
        personalPlate: true,
        description: true,
        user: { select: personSelect },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /** Sabit araçta belirtilen güne ait ilave kişiler */
  findDayPassengers(date: Date) {
    return prisma.assignmentDayPassenger.findMany({
      where: { date, assignment: { cancelledAt: null } },
      select: {
        assignmentId: true,
        removedAt: true,
        user: { select: personSelect },
      },
      orderBy: { user: { firstName: "asc" } },
    });
  }

  /** Belirtilen güne ait yönetici notlarını getirir */
  findManagerNotes(reportDate: Date) {
    return prisma.dailyVehicleManagerNote.findMany({
      where: { reportDate },
      select: {
        assignmentId: true,
        note: true,
        reportDate: true,
        createdById: true,
        updatedById: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  /** Bir atamanın belirli güne ait yönetici notunu kaydeder */
  /** Yönetici notunu ve değişiklik geçmişini birlikte kaydeder */
  async upsertManagerNote(
    assignmentId: number,
    reportDate: Date,
    note: string,
    actorId: number,
  ) {
    return prisma.$transaction(
      async (tx) => {
        const where = {
          assignmentId_reportDate: {
            assignmentId,
            reportDate,
          },
        };

        // Daha önce bu gün için yazılmış not var mı?
        const existing = await tx.dailyVehicleManagerNote.findUnique({
          where,
        });

        // İçerik değişmemişse tekrar kayıt oluşturma
        if (existing && existing.note === note) {
          return existing;
        }

        // Güncel notu kaydet
        const saved = await tx.dailyVehicleManagerNote.upsert({
          where,
          create: {
            assignmentId,
            reportDate,
            note,
            createdById: actorId,
            updatedById: actorId,
          },
          update: {
            note,
            updatedById: actorId,
          },
        });

        // Yapılan işlemi belirle
        const action = !note
          ? "CLEARED"
          : existing
            ? "UPDATED"
            : "CREATED";

        // Değişiklik geçmişini kaydet
        await tx.dailyVehicleManagerNoteHistory.create({
          data: {
            assignmentId,
            reportDate,
            action,
            oldNote: existing?.note ?? null,
            newNote: note,
            actorId,
          },
        });

        return saved;
      },
      {
        isolationLevel: "Serializable",
      },
    );
  }
  /** Notu güncellenecek atamanın araç türü (sabit / değişken) */
  findAssignmentVehicleUsage(assignmentId: number) {
    return prisma.vehicleAssignment.findUnique({
      where: { id: assignmentId },
      select: { vehicle: { select: { usageType: true } } },
    });
  }

  /**
   * Sabit araçta yönetici notu güne bağlı değildir: not atamanın kendisine
   * yazılır ve atama geçmişine "not değişti" olarak kaydedilir.
   */
  async updateAssignmentNote(
    assignmentId: number,
    reportDate: Date,
    note: string,
    actorId: number,
  ) {
    return prisma.$transaction(async (tx) => {
      const select = {
        userId: true,
        startedAt: true,
        endedAt: true,
        note: true,
        updatedAt: true,
      } as const;
      const snap = (item: {
        userId: number;
        startedAt: Date;
        endedAt: Date | null;
        note: string | null;
      }) => ({
        userId: item.userId,
        startedAt: item.startedAt.toISOString(),
        endedAt: item.endedAt?.toISOString() ?? null,
        note: item.note,
      });

      const before = await tx.vehicleAssignment.findUniqueOrThrow({
        where: { id: assignmentId },
        select,
      });
      const value = note || null;

      // İçerik değişmemişse kayıt oluşturma
      if (before.note === value) {
        return {
          assignmentId,
          reportDate,
          note,
          updatedById: actorId,
          updatedAt: before.updatedAt,
        };
      }

      const after = await tx.vehicleAssignment.update({
        where: { id: assignmentId },
        data: { note: value },
        select,
      });

      await tx.assignmentEvent.create({
        data: {
          assignmentId,
          type: "UPDATED",
          actorId,
          before: snap(before),
          after: snap(after),
        },
      });

      // Not geçmişine de yaz: yeni not girilince eski not kaybolmasın
      await tx.dailyVehicleManagerNoteHistory.create({
        data: {
          assignmentId,
          reportDate,
          action: !value ? "CLEARED" : before.note ? "UPDATED" : "CREATED",
          oldNote: before.note,
          newNote: value ?? "",
          actorId,
        },
      });

      return {
        assignmentId,
        reportDate,
        note,
        updatedById: actorId,
        updatedAt: after.updatedAt,
      };
    });
  }

  /** Aralık içinde yapılan işlemler (geçmiş tablosundan) */
  /** Aralık içinde yapılan atama işlemleri */
  findEvents(from: Date, to: Date): Promise<EventRecord[]> {
    return prisma.assignmentEvent.findMany({
      where: { createdAt: { gte: from, lt: to } },
      include: eventInclude,
      orderBy: { createdAt: "asc" },
    });
  }

  /** Aralık içinde yapılan yönetici notu değişiklikleri */
  findManagerNoteEvents(
    from: Date,
    to: Date,
  ): Promise<ManagerNoteEventRecord[]> {
    return prisma.dailyVehicleManagerNoteHistory.findMany({
      where: {
        createdAt: {
          gte: from,
          lt: to,
        },
      },
      include: managerNoteEventInclude,
      orderBy: {
        createdAt: "asc",
      },
    });
  }

  /** Aracın tüm yönetici notu kayıtları, en yeni üstte (iptal edilen atamalar hariç) */
  findVehicleNoteHistory(vehicleId: number): Promise<NoteHistoryRecord[]> {
    return prisma.dailyVehicleManagerNoteHistory.findMany({
      where: { assignment: { vehicleId, cancelledAt: null } },
      include: noteHistoryInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 300,
    });
  }

  /** Aracın türü ve şu an süren atamaları (güncel notu bulmak için) */
  findVehicleWithActiveAssignments(vehicleId: number, now: Date) {
    return prisma.vehicle.findUnique({
      where: { id: vehicleId },
      select: {
        usageType: true,
        assignments: {
          where: {
            cancelledAt: null,
            startedAt: { lte: now },
            OR: [{ endedAt: null }, { endedAt: { gt: now } }],
          },
          select: { id: true, note: true },
        },
      },
    });
  }
}