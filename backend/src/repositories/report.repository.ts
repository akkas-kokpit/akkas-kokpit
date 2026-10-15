import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

const personSelect = { id: true, firstName: true, lastName: true } as const;
const vehicleSelect = { id: true, plate: true, brandModel: true } as const;

const usageInclude = {
  user: { select: personSelect },
  endedBy: { select: personSelect },
  lentFrom: { select: { user: { select: personSelect } } },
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

  /**
   * Aralıkta planlanmış ama iptal edilmiş atamalar.
   * Sistemin kendi açtığı "sahibine geri dönüş" kayıtları listelenmez.
   */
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

  /** Bir günün çalışan kayıtları (açıklama / bölge sütunu için) */
  findEntries(entryDate: Date) {
    return prisma.dailyEntry.findMany({
      where: { entryDate },
      select: { userId: true, type: true, description: true },
      orderBy: { createdAt: "asc" },
    });
  }

  /** Aralık içinde yapılan işlemler (geçmiş tablosundan) */
  findEvents(from: Date, to: Date): Promise<EventRecord[]> {
    return prisma.assignmentEvent.findMany({
      where: { createdAt: { gte: from, lt: to } },
      include: eventInclude,
      orderBy: { createdAt: "asc" },
    });
  }
}
