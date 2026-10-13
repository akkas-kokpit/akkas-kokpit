import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

const assignmentInclude = {
  vehicle: {
    select: { id: true, plate: true, brandModel: true, usageType: true },
  },
  user: {
    select: { id: true, firstName: true, lastName: true, phone: true },
  },
  assignedBy: {
    select: { id: true, firstName: true, lastName: true },
  },
} satisfies Prisma.VehicleAssignmentInclude;

export type AssignmentWithRelations = Prisma.VehicleAssignmentGetPayload<{
  include: typeof assignmentInclude;
}>;

type AssignmentWindow = {
  vehicleId: number;
  userId: number;
  startedAt: Date;
  endedAt: Date | null;
};

/** Çakışan atama bulunduğunda işlemi geri almak için fırlatılır. */
export class AssignmentConflictError extends Error {
  constructor(
    readonly kind: "vehicle" | "user",
    readonly assignment: AssignmentWithRelations,
  ) {
    super("Assignment conflict");
    this.name = "AssignmentConflictError";
  }
}

async function assertNoOverlap(
  db: Prisma.TransactionClient,
  window: AssignmentWindow,
  excludeId?: number,
): Promise<void> {
  const overlapsWindow: Prisma.VehicleAssignmentWhereInput = {
    ...(window.endedAt ? { startedAt: { lt: window.endedAt } } : {}),
    OR: [{ endedAt: null }, { endedAt: { gt: window.startedAt } }],
    ...(excludeId ? { id: { not: excludeId } } : {}),
  };

  const vehicleConflict = await db.vehicleAssignment.findFirst({
    where: { ...overlapsWindow, vehicleId: window.vehicleId },
    include: assignmentInclude,
  });

  if (vehicleConflict) {
    throw new AssignmentConflictError("vehicle", vehicleConflict);
  }

  const userConflict = await db.vehicleAssignment.findFirst({
    where: { ...overlapsWindow, userId: window.userId },
    include: assignmentInclude,
  });

  if (userConflict) {
    throw new AssignmentConflictError("user", userConflict);
  }
}

export class AssignmentRepository {
  /** [from, to) aralığıyla kesişen tüm atamalar */
  findInRange(from: Date, to: Date): Promise<AssignmentWithRelations[]> {
    return prisma.vehicleAssignment.findMany({
      where: {
        startedAt: { lt: to },
        OR: [{ endedAt: null }, { endedAt: { gt: from } }],
      },
      include: assignmentInclude,
      orderBy: { startedAt: "asc" },
    });
  }

  findById(id: number): Promise<AssignmentWithRelations | null> {
    return prisma.vehicleAssignment.findUnique({
      where: { id },
      include: assignmentInclude,
    });
  }

  /**
   * Tek işlemde: (sabit araçta) önceki süresiz atamaları bırakır,
   * çakışma kontrolü yapar, yeni atamayı açar. Biri başarısız olursa hiçbiri uygulanmaz.
   */
  create(
    data: AssignmentWindow & { assignedById: number; note: string | null },
    options: { releaseOpenEnded: boolean },
  ): Promise<{
    assignment: AssignmentWithRelations;
    released: AssignmentWithRelations[];
  }> {
    return prisma.$transaction(async (tx) => {
      let released: AssignmentWithRelations[] = [];

      if (options.releaseOpenEnded) {
        released = await tx.vehicleAssignment.findMany({
          where: {
            endedAt: null,
            startedAt: { lt: data.startedAt },
            OR: [{ vehicleId: data.vehicleId }, { userId: data.userId }],
          },
          include: assignmentInclude,
        });

        if (released.length > 0) {
          await tx.vehicleAssignment.updateMany({
            where: { id: { in: released.map((item) => item.id) } },
            data: { endedAt: data.startedAt },
          });
        }
      }

      await assertNoOverlap(tx, data);

      const assignment = await tx.vehicleAssignment.create({
        data: {
          vehicleId: data.vehicleId,
          userId: data.userId,
          assignedById: data.assignedById,
          startedAt: data.startedAt,
          endedAt: data.endedAt,
          note: data.note,
        },
        include: assignmentInclude,
      });

      return { assignment, released };
    });
  }

  update(
    id: number,
    data: AssignmentWindow & { note: string | null },
  ): Promise<AssignmentWithRelations> {
    return prisma.$transaction(async (tx) => {
      await assertNoOverlap(tx, data, id);

      return tx.vehicleAssignment.update({
        where: { id },
        data: {
          userId: data.userId,
          startedAt: data.startedAt,
          endedAt: data.endedAt,
          note: data.note,
        },
        include: assignmentInclude,
      });
    });
  }

  endAt(id: number, at: Date): Promise<AssignmentWithRelations> {
    return prisma.vehicleAssignment.update({
      where: { id },
      data: { endedAt: at },
      include: assignmentInclude,
    });
  }

  async delete(id: number): Promise<void> {
    await prisma.vehicleAssignment.delete({ where: { id } });
  }
}
