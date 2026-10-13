import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

const currentAssignmentInclude = {
  assignments: {
    where: { endedAt: null },
    take: 1,
    select: {
      id: true,
      startedAt: true,
      user: {
        select: { id: true, firstName: true, lastName: true },
      },
    },
  },
} satisfies Prisma.VehicleInclude;

export type VehicleWithCurrentAssignment = Prisma.VehicleGetPayload<{
  include: typeof currentAssignmentInclude;
}>;

const vehicleSummarySelect = {
  id: true,
  plate: true,
  brandModel: true,
} satisfies Prisma.VehicleSelect;

export class VehicleRepository {
  findAll(): Promise<VehicleWithCurrentAssignment[]> {
    return prisma.vehicle.findMany({
      include: currentAssignmentInclude,
      orderBy: { plate: "asc" },
    });
  }

  findById(id: number): Promise<VehicleWithCurrentAssignment | null> {
    return prisma.vehicle.findUnique({
      where: { id },
      include: currentAssignmentInclude,
    });
  }

  findByPlate(plate: string) {
    return prisma.vehicle.findUnique({ where: { plate } });
  }

  create(data: {
    plate: string;
    brandModel: string;
  }): Promise<VehicleWithCurrentAssignment> {
    return prisma.vehicle.create({
      data,
      include: currentAssignmentInclude,
    });
  }

  findAssignableUsers() {
    return prisma.user.findMany({
      where: { isActive: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        role: true,
        assignments: {
          where: { endedAt: null },
          take: 1,
          select: { vehicle: { select: vehicleSummarySelect } },
        },
      },
    });
  }

  /**
   * Tek işlemde: aracın ve kişinin devam eden atamalarını bitirir,
   * yeni atamayı açar. Biri başarısız olursa hiçbiri uygulanmaz.
   */
  assign(vehicleId: number, userId: number, assignedById: number) {
    return prisma.$transaction(async (tx) => {
      const now = new Date();

      const previousUserAssignment = await tx.vehicleAssignment.findFirst({
        where: { userId, endedAt: null },
        select: { vehicle: { select: vehicleSummarySelect } },
      });

      await tx.vehicleAssignment.updateMany({
        where: {
          endedAt: null,
          OR: [{ vehicleId }, { userId }],
        },
        data: { endedAt: now },
      });

      await tx.vehicleAssignment.create({
        data: { vehicleId, userId, assignedById, startedAt: now },
      });

      const releasedVehicle =
        previousUserAssignment &&
        previousUserAssignment.vehicle.id !== vehicleId
          ? previousUserAssignment.vehicle
          : null;

      return { releasedVehicle };
    });
  }

  endCurrentAssignment(vehicleId: number) {
    return prisma.vehicleAssignment.updateMany({
      where: { vehicleId, endedAt: null },
      data: { endedAt: new Date() },
    });
  }
}
