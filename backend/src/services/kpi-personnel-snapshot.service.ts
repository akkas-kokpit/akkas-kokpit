import { prisma } from "../config/env.js";

export class KpiPersonnelSnapshotService {
  private validateId(id: number, label: string) {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error(`Invalid ${label} ID.`);
    }
  }

  async get(userId: number, periodId: number) {
    this.validateId(userId, "employee");
    this.validateId(periodId, "period");

    return prisma.kpiPersonnelSnapshot.findUnique({
      where: {
        userId_periodId: {
          userId,
          periodId,
        },
      },
      include: {
        obligations: true,
        workDays: {
          orderBy: { date: "asc" },
        },
      },
    });
  }

  async createPending(
    userId: number,
    periodId: number,
  ) {
    this.validateId(userId, "employee");
    this.validateId(periodId, "period");

    return prisma.$transaction(async (tx) => {
      const period = await tx.kpiPeriod.findUnique({
        where: { id: periodId },
      });

      if (!period) {
        throw new Error("KPI period not found.");
      }

      if (period.status !== "OPEN") {
        throw new Error("KPI period is not editable.");
      }

      const existingEvaluation =
        await tx.kpiEvaluation.findUnique({
          where: {
            userId_periodId: {
              userId,
              periodId,
            },
          },
        });

      if (existingEvaluation) {
        throw new Error(
          "Existing evaluation prevents snapshot creation.",
        );
      }

      const existing =
        await tx.kpiPersonnelSnapshot.findUnique({
          where: {
            userId_periodId: {
              userId,
              periodId,
            },
          },
        });

      if (existing) {
        return existing;
      }

      const user = await tx.user.findUnique({
        where: { id: userId },

        select: {
          id: true,
          firstName: true,
          lastName: true,
          isActive: true,
          role: true,

          profile: {
            select: {
              actualStartDate: true,
              officialStartDate: true,
              leaveDate: true,
              employmentStatus: true,
              workType: true,
            },
          },

          teamMemberships: {
            select: {
              createdAt: true,
              team: {
                select: {
                  id: true,
                  name: true,
                  managerId: true,
                },
              },
            },
          },

          roleAssignments: {
            select: {
              createdAt: true,
              role: {
                select: {
                  id: true,
                  name: true,
                  permissions: {
                    select: {
                      permission: true,
                    },
                  },
                },
              },
            },
          },

          extraPermissions: {
            select: {
              permission: true,
              createdAt: true,
            },
          },

          pdksWorkSchedule: {
            select: {
              dailyTargetMinutes: true,
              createdAt: true,
              updatedAt: true,
            },
          },
        },
      });

      if (!user) {
        throw new Error("Employee not found.");
      }

      const capturedAt = new Date().toISOString();

      return tx.kpiPersonnelSnapshot.create({
        data: {
          userId,
          periodId,

          employeeName:
            `${user.firstName} ${user.lastName}`.trim(),

          employmentStartDate:
            user.profile?.actualStartDate ??
            user.profile?.officialStartDate ??
            null,

          employmentEndDate:
            user.profile?.leaveDate ?? null,

          workType:
            user.profile?.workType ?? null,

          teamSnapshot: {
            source: "CURRENT_STATE",
            capturedAt,
            historicalVerified: false,

            teams: user.teamMemberships.map(
              (membership) => ({
                id: membership.team.id,
                name: membership.team.name,
                managerId: membership.team.managerId,
                membershipCreatedAt:
                  membership.createdAt.toISOString(),
              }),
            ),
          },

          permissionSnapshot: {
            source: "CURRENT_STATE",
            capturedAt,
            historicalVerified: false,

            legacyRole: user.role,

            roles: user.roleAssignments.map(
              (assignment) => ({
                id: assignment.role.id,
                name: assignment.role.name,
                assignedAt:
                  assignment.createdAt.toISOString(),

                permissions:
                  assignment.role.permissions.map(
                    (item) => item.permission,
                  ),
              }),
            ),

            extraPermissions:
              user.extraPermissions.map(
                (item) => ({
                  permission: item.permission,
                  assignedAt:
                    item.createdAt.toISOString(),
                }),
              ),
          },

          scheduleSnapshot: {
            source: "CURRENT_STATE",
            capturedAt,
            historicalVerified: false,

            employmentStatus:
              user.profile?.employmentStatus ?? null,

            isActive: user.isActive,

            schedule: user.pdksWorkSchedule
              ? {
                  dailyTargetMinutes:
                    user.pdksWorkSchedule.dailyTargetMinutes,

                  createdAt:
                    user.pdksWorkSchedule.createdAt.toISOString(),

                  updatedAt:
                    user.pdksWorkSchedule.updatedAt.toISOString(),
                }
              : null,
          },

          verificationStatus: "PENDING",

          verificationNote:
            "Current personnel data captured. Historical verification required.",
        },
      });
    }, {
      isolationLevel: "Serializable",
    });
  }
}

export const kpiPersonnelSnapshotService =
  new KpiPersonnelSnapshotService();