import { prisma } from "../config/env.js";
import type { EntryType, Prisma } from "../generated/prisma/client.js";

const vehicleSummarySelect = {
  id: true,
  plate: true,
  brandModel: true,
} satisfies Prisma.VehicleSelect;

const entryInclude = {
  vehicle: { select: vehicleSummarySelect },
} satisfies Prisma.DailyEntryInclude;

export type DailyEntryWithVehicle = Prisma.DailyEntryGetPayload<{
  include: typeof entryInclude;
}>;

export class DailyEntryRepository {
  findByUserAndDate(
    userId: number,
    entryDate: Date,
  ): Promise<DailyEntryWithVehicle[]> {
    return prisma.dailyEntry.findMany({
      where: { userId, entryDate },
      include: entryInclude,
      orderBy: { createdAt: "asc" },
    });
  }

  findUpcoming(
    userId: number,
    afterDate: Date,
    limit: number,
  ): Promise<DailyEntryWithVehicle[]> {
    return prisma.dailyEntry.findMany({
      where: { userId, entryDate: { gt: afterDate } },
      include: entryInclude,
      orderBy: [{ entryDate: "asc" }, { createdAt: "asc" }],
      take: limit,
    });
  }

  findById(id: number): Promise<DailyEntryWithVehicle | null> {
    return prisma.dailyEntry.findUnique({
      where: { id },
      include: entryInclude,
    });
  }

  async findCurrentVehicle(userId: number) {
    const assignment = await prisma.vehicleAssignment.findFirst({
      where: { userId, endedAt: null },
      select: { vehicle: { select: vehicleSummarySelect } },
    });

    return assignment?.vehicle ?? null;
  }

  create(data: {
    userId: number;
    vehicleId: number;
    entryDate: Date;
    type: EntryType;
    description: string;
  }): Promise<DailyEntryWithVehicle> {
    return prisma.dailyEntry.create({ data, include: entryInclude });
  }

  update(
    id: number,
    data: { type?: EntryType; description?: string },
  ): Promise<DailyEntryWithVehicle> {
    return prisma.dailyEntry.update({
      where: { id },
      data,
      include: entryInclude,
    });
  }

  async delete(id: number): Promise<void> {
    await prisma.dailyEntry.delete({ where: { id } });
  }
}
