import { prisma } from "../config/env.js";

export interface CreateKpiObligationInput {
  assignmentId: number;
  validFrom: string;
  validUntil: string;
  obligationStatus: "REQUIRED" | "NOT_REQUIRED";
}

export class KpiObligationService {
  private validateId(id: number, label: string) {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error(`Invalid ${label} ID.`);
    }
  }

  private parseDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new Error("Invalid obligation date format.");
    }

    const date = new Date(`${value}T00:00:00Z`);

    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    ) {
      throw new Error("Invalid obligation date.");
    }

    return date;
  }

  validateInput(input: CreateKpiObligationInput) {
    this.validateId(
      input.assignmentId,
      "assignment",
    );

    const validFrom =
      this.parseDate(input.validFrom);

    const validUntil =
      this.parseDate(input.validUntil);

    if (validFrom > validUntil) {
      throw new Error("Invalid obligation date range.");
    }

    if (
      !["REQUIRED", "NOT_REQUIRED"].includes(
        input.obligationStatus,
      )
    ) {
      throw new Error("Invalid obligation status.");
    }

    return {
      assignmentId: input.assignmentId,
      validFrom,
      validUntil,
      obligationStatus: input.obligationStatus,
    };
  }

  async list(snapshotId: number) {
    this.validateId(snapshotId, "snapshot");

    return prisma.kpiObligation.findMany({
      where: { snapshotId },

      include: {
        assignment: {
          include: {
            definition: true,
          },
        },
      },

      orderBy: [
        { assignmentId: "asc" },
        { validFrom: "asc" },
        { id: "asc" },
      ],
    });
  }

  async createPending(
    snapshotId: number,
    input: CreateKpiObligationInput,
  ) {
    this.validateId(snapshotId, "snapshot");

    const validated = this.validateInput(input);

    return prisma.$transaction(async (tx) => {
      const snapshot =
        await tx.kpiPersonnelSnapshot.findUnique({
          where: { id: snapshotId },

          include: {
            period: true,
          },
        });

      if (!snapshot) {
        throw new Error("Personnel snapshot not found.");
      }

      if (snapshot.period.status !== "OPEN") {
        throw new Error("KPI period is not editable.");
      }

      const evaluation =
        await tx.kpiEvaluation.findUnique({
          where: {
            userId_periodId: {
              userId: snapshot.userId,
              periodId: snapshot.periodId,
            },
          },
        });

      if (evaluation) {
        throw new Error(
          "Existing evaluation prevents obligation changes.",
        );
      }

      const assignment =
        await tx.kpiAssignment.findUnique({
          where: {
            id: validated.assignmentId,
          },

          include: {
            definition: true,
          },
        });

      if (
        !assignment ||
        !assignment.isActive ||
        !assignment.definition.isActive
      ) {
        throw new Error("Active KPI assignment not found.");
      }

      if (
        assignment.userId !== snapshot.userId ||
        assignment.periodId !== snapshot.periodId
      ) {
        throw new Error(
          "Assignment and snapshot do not belong to the same employee and period.",
        );
      }

      if (
        validated.validFrom < snapshot.period.startDate ||
        validated.validUntil > snapshot.period.endDate
      ) {
        throw new Error(
          "Obligation dates must remain inside the KPI period.",
        );
      }

      const overlapping =
        await tx.kpiObligation.findFirst({
          where: {
            assignmentId: assignment.id,

            validFrom: {
              lte: validated.validUntil,
            },

            validUntil: {
              gte: validated.validFrom,
            },
          },
        });

      if (overlapping) {
        throw new Error(
          "Overlapping obligation date range.",
        );
      }

      return tx.kpiObligation.create({
        data: {
          snapshotId,
          assignmentId: assignment.id,

          validFrom: validated.validFrom,
          validUntil: validated.validUntil,

          obligationStatus:
            validated.obligationStatus,

          verificationStatus: "PENDING",

          verificationNote:
            "Historical obligation requires authorized verification.",
        },
      });
    }, {
      isolationLevel: "Serializable",
    });
  }
}

export const kpiObligationService =
  new KpiObligationService();