import { prisma } from "../config/env.js";
import type {
  EntryType,
  Prisma,
  TransportMode,
} from "../generated/prisma/client.js";
import { istanbulDayStart } from "../utils/istanbul-date.js";

const vehicleSummarySelect = {
  id: true,
  plate: true,
  brandModel: true,
} satisfies Prisma.VehicleSelect;

const entryInclude = {
  vehicle: { select: vehicleSummarySelect },
  photos: { select: { id: true, storedName: true }, orderBy: { id: "asc" } },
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

  /**
   * Kişinin o güne (İstanbul saatiyle) denk gelen atamaları, teslim sırasına göre.
   * Kişi aracı süren de olabilir, ilave kişi de: atamanın ilave kişisi ya da
   * sabit araçta sadece o güne eklenmiş ilave kişi.
   */
  findAssignmentsForDay(userId: number, date: string) {
    const dayStart = istanbulDayStart(date);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    return prisma.vehicleAssignment.findMany({
      where: {
        // İptal edilen (hiç başlamamış) atama araç vermez
        cancelledAt: null,
        startedAt: { lt: dayEnd },
        AND: [
          { OR: [{ endedAt: null }, { endedAt: { gt: dayStart } }] },
          {
            OR: [
              { userId },
              { passengers: { some: { userId } } },
              {
                dayPassengers: {
                  some: { userId, date: new Date(`${date}T00:00:00.000Z`) },
                },
              },
            ],
          },
        ],
      },
      orderBy: { startedAt: "asc" },
      select: {
        startedAt: true,
        endedAt: true,
        vehicle: { select: vehicleSummarySelect },
      },
    });
  }

  /** Kişi kartındaki şahsi araç (kart yoksa null) */
  findPersonalVehicle(userId: number) {
    return prisma.personnelProfile.findUnique({
      where: { userId },
      select: { personalVehiclePlate: true, personalVehicleModel: true },
    });
  }

  /** Plakayı kişi kartına yazar; kişi kartı henüz açılmamışsa oluşturulur */
  async savePersonalPlate(userId: number, plate: string): Promise<void> {
    await prisma.personnelProfile.upsert({
      where: { userId },
      create: { userId, personalVehiclePlate: plate },
      update: { personalVehiclePlate: plate },
    });
  }

  create(data: {
    userId: number;
    vehicleId: number | null;
    transportMode: TransportMode;
    personalPlate: string | null;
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

  async addPhoto(data: {
    entryId: number;
    storedName: string;
    mimeType: string;
    size: number;
  }): Promise<void> {
    await prisma.dailyEntryPhoto.create({ data });
  }

  findPhoto(id: number) {
    return prisma.dailyEntryPhoto.findUnique({
      where: { id },
      select: { storedName: true, mimeType: true },
    });
  }

  async deletePhoto(id: number): Promise<void> {
    await prisma.dailyEntryPhoto.delete({ where: { id } });
  }

  async delete(id: number): Promise<void> {
    await prisma.dailyEntry.delete({ where: { id } });
  }
}