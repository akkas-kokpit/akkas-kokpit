import { prisma } from "../config/env.js";
import type {
  Prisma,
  Vehicle,
  VehicleUsage,
  VehicleLocation,
} from "../generated/prisma/client.js";

const currentAssignmentSelect = {
  id: true,
  startedAt: true,
  endedAt: true,
  user: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.VehicleAssignmentSelect;

type CurrentAssignment = Prisma.VehicleAssignmentGetPayload<{
  select: typeof currentAssignmentSelect;
}>;

export type VehicleWithCurrentAssignment = Vehicle & {
  assignments: CurrentAssignment[];
};

/** Verilen anda devam eden atama: başlamış, bitmemiş ve iptal edilmemiş */
function currentAssignmentInclude(now: Date) {
  return {
    assignments: {
      where: {
        // iptal edilenler sayılmaz
        cancelledAt: null,
        startedAt: { lte: now },
        OR: [{ endedAt: null }, { endedAt: { gt: now } }],
      },
      orderBy: { startedAt: "desc" as const },
      take: 1,
      select: currentAssignmentSelect,
    },
  } satisfies Prisma.VehicleInclude;
}

export class VehicleRepository {
  findAll(now = new Date()): Promise<VehicleWithCurrentAssignment[]> {
    return prisma.vehicle.findMany({
      include: currentAssignmentInclude(now),
      orderBy: { plate: "asc" },
    });
  }

  findById(
    id: number,
    now = new Date(),
  ): Promise<VehicleWithCurrentAssignment | null> {
    return prisma.vehicle.findUnique({
      where: { id },
      include: currentAssignmentInclude(now),
    });
  }

  findByPlate(plate: string) {
    return prisma.vehicle.findUnique({ where: { plate } });
  }

  create(data: {
    plate: string;
    brandModel: string;
    usageType: VehicleUsage | null;
    location: VehicleLocation | null;
    city: string | null;
  }): Promise<VehicleWithCurrentAssignment> {
    return prisma.vehicle.create({
      data,
      include: currentAssignmentInclude(new Date()),
    });
  }

  update(
    id: number,
    data: Prisma.VehicleUpdateInput,
  ): Promise<VehicleWithCurrentAssignment> {
    return prisma.vehicle.update({
      where: { id },
      data,
      include: currentAssignmentInclude(new Date()),
    });
  }

  async hasOpenEndedAssignment(vehicleId: number): Promise<boolean> {
    const count = await prisma.vehicleAssignment.count({
      // iptal edilenler sayılmaz
      where: { vehicleId, endedAt: null, cancelledAt: null },
    });
    return count > 0;
  }

  async hasActiveOrUpcomingAssignment(
    vehicleId: number,
    now = new Date(),
  ): Promise<boolean> {
    const count = await prisma.vehicleAssignment.count({
      where: {
        vehicleId,
        // iptal edilenler sayılmaz
        cancelledAt: null,
        OR: [{ endedAt: null }, { endedAt: { gt: now } }],
      },
    });
    return count > 0;
  }
}
