import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
  phone: true,
} as const;

const vehicleSelect = { id: true, plate: true, brandModel: true } as const;

const entryInclude = {
  user: { select: personSelect },
  vehicle: { select: vehicleSelect },
  photos: { select: { id: true }, orderBy: { id: "asc" } },
} satisfies Prisma.DailyEntryInclude;

const assignmentSelect = {
  user: { select: { ...personSelect, role: true, isActive: true } },
  vehicle: { select: vehicleSelect },
} satisfies Prisma.VehicleAssignmentSelect;

export type OverviewEntryRecord = Prisma.DailyEntryGetPayload<{
  include: typeof entryInclude;
}>;

export type OverviewAssignmentRecord = Prisma.VehicleAssignmentGetPayload<{
  select: typeof assignmentSelect;
}>;

export class DailyOverviewRepository {
  /** Seçilen günün tüm kayıtları */
  findEntries(entryDate: Date): Promise<OverviewEntryRecord[]> {
    return prisma.dailyEntry.findMany({
      where: { entryDate },
      include: entryInclude,
      orderBy: { createdAt: "asc" },
    });
  }

  /** O güne denk gelen (iptal edilmemiş) atamalar: kimin o gün aracı vardı */
  findAssignmentsForDay(
    dayStart: Date,
    dayEnd: Date,
  ): Promise<OverviewAssignmentRecord[]> {
    return prisma.vehicleAssignment.findMany({
      where: {
        cancelledAt: null,
        startedAt: { lt: dayEnd },
        OR: [{ endedAt: null }, { endedAt: { gt: dayStart } }],
      },
      select: assignmentSelect,
      orderBy: { startedAt: "asc" },
    });
  }
}
