import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { hashPassword } from "../utils/password.js";

import { kpiPeriodService } from "../services/kpi-period.service.js";
import { kpiAssignmentService } from "../services/kpi-assignment.service.js";
import { kpiPersonnelSnapshotService } from "../services/kpi-personnel-snapshot.service.js";
import { kpiObligationService } from "../services/kpi-obligation.service.js";
import { kpiWorkDayService } from "../services/kpi-work-day.service.js";
import { kpiVerificationService } from "../services/kpi-verification.service.js";

import {
  kpiHistoricalCorrectionService,
  type KpiEmploymentCorrectionInput,
} from "../services/kpi-historical-correction.service.js";

async function main() {
  const database = new URL(process.env.DATABASE_URL ?? "");

  if (
    !["localhost", "127.0.0.1"].includes(database.hostname) ||
    database.port !== "5435" ||
    database.pathname !== "/akkas_kokpit_test"
  ) {
    throw new Error("Only local test database is allowed.");
  }

  const token = randomUUID();
  const name = `KPI CORRECTION TEST ${token}`;

  const temporaryUsers: {
    id: number;
    email: string;
  }[] = [];

  let periodId: number | undefined;
  let passed = 0;

  function pass(name: string) {
    passed++;
    console.log(`PASS: ${name}`);
  }

  const expectError = (code: string) =>
    (error: unknown) =>
      error instanceof AppError &&
      error.code === code;

  async function createActor(
    label: string,
    permissions: string[],
  ) {
    const email =
      `kpi-test-${label}-${token}@example.invalid`;

    const passwordHash =
      await hashPassword(randomUUID());

    const actor = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          firstName: "KPI",
          lastName: `Test ${label}`,
          email,
          passwordHash,
          role: "USER",
          isActive: true,
          mustChangePassword: false,
        },
        select: { id: true, email: true },
      });

      for (const permission of permissions) {
        await tx.userPermission.create({
          data: {
            userId: user.id,
            permission,
          },
        });
      }

      return user;
    });

    temporaryUsers.push(actor);

    return actor;
  }

  const initial: KpiEmploymentCorrectionInput = {
    employmentStartDate: "2026-01-01",
    employmentEndDate: null,
    workType: "FULL_TIME",
    reason: "Synthetic employment data for local testing.",
  };

  const correction: KpiEmploymentCorrectionInput = {
    employmentStartDate: "2026-04-01",
    employmentEndDate: null,
    workType: "PART_TIME",
    reason: "Historical employment records corrected.",
  };

  const note =
    "Synthetic historical verification for integration test.";

  try {
    const manager = await createActor("manager", [
      "kpi:view",
      "kpi:view-all",
      "kpi:manage",
      "kpi:verify",
    ]);

    const employee = await createActor("employee", [
      "kpi:view",
      "kpi:manage",
      "kpi:verify",
    ]);

    const viewer = await createActor("viewer", [
      "kpi:view",
    ]);

    const managerOnly = await createActor("manage-only", [
      "kpi:view",
      "kpi:manage",
    ]);

    const period = await kpiPeriodService.create({
      name,
      startDate: "2026-04-01",
      endDate: "2026-04-30",
    });

    periodId = period.id;

    const assignments =
      await kpiAssignmentService.replaceAssignments(
        employee.id,
        period.id,
        [{
          criterionCode: "SALES_VISIT_TOTAL_COUNT",
          targetValue: 20,
          weight: 100,
        }],
      );

    const assignment = assignments[0]!;

    const snapshot =
      await kpiPersonnelSnapshotService.createPending(
        employee.id,
        period.id,
      );

    await assert.rejects(
      () => kpiHistoricalCorrectionService.correctEmployment(
        viewer.id, snapshot.id, initial,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized correction rejected");

    await assert.rejects(
      () => kpiHistoricalCorrectionService.correctEmployment(
        managerOnly.id, snapshot.id, initial,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Management permission alone cannot correct");

    await assert.rejects(
      () => kpiHistoricalCorrectionService.correctEmployment(
        employee.id, snapshot.id, initial,
      ),
      expectError("KPI_SELF_APPROVAL_FORBIDDEN"),
    );

    pass("Self correction rejected");

    await assert.rejects(
      () => kpiHistoricalCorrectionService.correctEmployment(
        manager.id,
        snapshot.id,
        {
          ...initial,
          employmentStartDate: "2026-05-01",
        },
      ),
      expectError("KPI_EMPLOYMENT_OUTSIDE_PERIOD"),
    );

    pass("Employment outside period rejected");

    const first =
      await kpiHistoricalCorrectionService.correctEmployment(
        manager.id,
        snapshot.id,
        initial,
      );

    assert.equal(first.snapshot.workType, "FULL_TIME");
    assert.equal(first.snapshot.verificationStatus, "PENDING");

    pass("Missing employment information corrected");

    const initialHistory =
      await prisma.kpiHistoricalChange.findMany({
        where: { snapshotId: snapshot.id },
      });

    assert.equal(initialHistory.length, 1);
    assert.equal(initialHistory[0]?.action, "CORRECTION");
    assert.equal(initialHistory[0]?.actorId, manager.id);

    pass("Initial correction audit recorded");

    await kpiVerificationService.verifySnapshot(
      manager.id, snapshot.id, note,
    );

    const obligation =
      await kpiObligationService.createPending(
        snapshot.id,
        {
          assignmentId: assignment.id,
          validFrom: "2026-04-01",
          validUntil: "2026-04-30",
          obligationStatus: "REQUIRED",
        },
      );

    await kpiVerificationService.verifyObligation(
      manager.id, obligation.id, note,
    );

    const day = await kpiWorkDayService.savePending(
      manager.id,
      snapshot.id,
      {
        date: "2026-04-02",
        attendanceRequired: true,
        expectedMinutes: 520,
        dailyReportRequired: true,
      },
    );

    await kpiVerificationService.verifyWorkDay(
      manager.id, day.id, note,
    );

    const pendingDay =
      await kpiWorkDayService.savePending(
        manager.id,
        snapshot.id,
        {
          date: "2026-04-03",
          attendanceRequired: null,
          expectedMinutes: null,
          dailyReportRequired: null,
        },
      );

    const corrected =
      await kpiHistoricalCorrectionService.correctEmployment(
        manager.id,
        snapshot.id,
        correction,
      );

    assert.equal(corrected.snapshot.workType, "PART_TIME");

    assert.equal(
      corrected.snapshot.employmentStartDate?.toISOString(),
      "2026-04-01T00:00:00.000Z",
    );

    pass("Authorized employment correction succeeds");

    assert.equal(
      corrected.snapshot.verificationStatus,
      "PENDING",
    );

    assert.equal(corrected.snapshot.verifiedAt, null);
    assert.equal(corrected.snapshot.verifiedById, null);
    assert.equal(corrected.requiresReverification, true);

    pass("Snapshot verification revoked");

    assert.equal(corrected.revokedObligationCount, 1);
    assert.equal(corrected.revokedWorkDayCount, 1);

    pass("Dependent verification counts correct");

    const resetObligation =
      await prisma.kpiObligation.findUniqueOrThrow({
        where: { id: obligation.id },
      });

    assert.equal(resetObligation.verificationStatus, "PENDING");
    assert.equal(resetObligation.verifiedAt, null);
    assert.equal(resetObligation.verifiedById, null);

    pass("Dependent obligation verification revoked");

    const resetDay =
      await prisma.kpiWorkDay.findUniqueOrThrow({
        where: { id: day.id },
      });

    assert.equal(resetDay.verificationStatus, "PENDING");
    assert.equal(resetDay.verifiedAt, null);
    assert.equal(resetDay.verifiedById, null);

    pass("Dependent work day verification revoked");

    assert.equal(resetDay.expectedMinutes, 520);
    assert.equal(resetObligation.obligationStatus, "REQUIRED");

    pass("Original obligation data preserved");

    const preservedPending =
      await prisma.kpiWorkDay.findUniqueOrThrow({
        where: { id: pendingDay.id },
      });

    assert.equal(
      preservedPending.updatedAt.getTime(),
      pendingDay.updatedAt.getTime(),
    );

    pass("Already pending work day unchanged");

    const history =
      await prisma.kpiHistoricalChange.findMany({
        where: { snapshotId: snapshot.id },
        orderBy: { id: "asc" },
      });

    assert.equal(history.length, 4);

    pass("All correction and revocation events recorded");

    const snapshotAudit = history.find(
      (item) =>
        item.entityType === "PERSONNEL_SNAPSHOT" &&
        item.reason === correction.reason,
    );

    assert.ok(snapshotAudit);

    const before =
      snapshotAudit.beforeData as Record<string, unknown>;

    const after =
      snapshotAudit.afterData as Record<string, unknown>;

    assert.equal(before.workType, "FULL_TIME");
    assert.equal(after.workType, "PART_TIME");

    assert.equal(before.verificationStatus, "VERIFIED");
    assert.equal(after.verificationStatus, "PENDING");

    pass("Before and after snapshot values preserved");

    const revocations = history.filter(
      (item) => item.action === "VERIFICATION_REVOKED",
    );

    assert.equal(revocations.length, 2);

    for (const event of revocations) {
      const oldData =
        event.beforeData as Record<string, unknown>;

      const newData =
        event.afterData as Record<string, unknown>;

      assert.equal(oldData.verificationStatus, "VERIFIED");
      assert.equal(oldData.verifiedById, manager.id);

      assert.equal(newData.verificationStatus, "PENDING");
      assert.equal(newData.verifiedById, null);

      assert.equal(event.actorId, manager.id);
      assert.equal(event.reason, correction.reason);
      assert.ok(event.createdAt instanceof Date);
    }

    pass("Previous verification audit information preserved");

    await assert.rejects(
      () => kpiHistoricalCorrectionService.correctEmployment(
        manager.id, snapshot.id, correction,
      ),
      expectError("KPI_NO_HISTORICAL_CHANGE"),
    );

    pass("Duplicate unchanged correction rejected");

    await assert.rejects(
      () => kpiVerificationService.verifyObligation(
        manager.id, obligation.id, note,
      ),
      expectError("KPI_SNAPSHOT_NOT_VERIFIED"),
    );

    pass("Obligation requires renewed snapshot verification");

    await assert.rejects(
      () => kpiVerificationService.verifyWorkDay(
        manager.id, day.id, note,
      ),
      expectError("KPI_SNAPSHOT_NOT_VERIFIED"),
    );

    pass("Work day requires renewed snapshot verification");

    const reverified =
      await kpiVerificationService.verifySnapshot(
        manager.id, snapshot.id, note,
      );

    assert.equal(reverified.verificationStatus, "VERIFIED");

    pass("Corrected snapshot can be reverified");

    // Update the pending work day to the corrected schedule.
    const revisedDay = await kpiWorkDayService.savePending(
      manager.id,
      snapshot.id,
      {
        date: "2026-04-02",
        attendanceRequired: true,
        expectedMinutes: 260,
        dailyReportRequired: true,
      },
    );

    const verifiedDay =
      await kpiVerificationService.verifyWorkDay(
        manager.id, revisedDay.id, note,
      );

    assert.equal(verifiedDay.expectedMinutes, 260);
    assert.equal(verifiedDay.verificationStatus, "VERIFIED");

    pass("Corrected work day can be reverified");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: { status: "CLOSED" },
    });

    await assert.rejects(
      () => kpiHistoricalCorrectionService.correctEmployment(
        manager.id, snapshot.id, initial,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Closed period correction rejected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "LOCKED",
        lockedAt: new Date(),
      },
    });

    await assert.rejects(
      () => kpiHistoricalCorrectionService.correctEmployment(
        manager.id, snapshot.id, initial,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Locked period correction rejected");

    const historyCount =
      await prisma.kpiHistoricalChange.count({
        where: { snapshotId: snapshot.id },
      });

    assert.equal(historyCount, 4);

    pass("Rejected corrections do not create audit records");

    const originalProfile =
      await prisma.personnelProfile.findUnique({
        where: { userId: employee.id },
      });

    assert.equal(originalProfile, null);

    pass("Real personnel profile remains unchanged");

    // Reopen temporary test period only.
    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "OPEN",
        lockedAt: null,
      },
    });

    await kpiVerificationService.verifyObligation(
      manager.id,
      obligation.id,
      note,
    );

    const revocationReason =
      "Independent verification revoked for historical review.";

    await assert.rejects(
      () => kpiHistoricalCorrectionService.revokeVerification(
        viewer.id,
        "WORK_DAY",
        day.id,
        revocationReason,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized revocation rejected");

    await assert.rejects(
      () => kpiHistoricalCorrectionService.revokeVerification(
        managerOnly.id,
        "WORK_DAY",
        day.id,
        revocationReason,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Management permission alone cannot revoke");

    await assert.rejects(
      () => kpiHistoricalCorrectionService.revokeVerification(
        employee.id,
        "WORK_DAY",
        day.id,
        revocationReason,
      ),
      expectError("KPI_SELF_APPROVAL_FORBIDDEN"),
    );

    pass("Self revocation rejected");

    await assert.rejects(
      () => kpiHistoricalCorrectionService.revokeVerification(
        manager.id,
        "WORK_DAY",
        day.id,
        "short",
      ),
      expectError("KPI_INVALID_HISTORICAL_CORRECTION"),
    );

    pass("Short revocation reason rejected");

    await assert.rejects(
      () => kpiHistoricalCorrectionService.revokeVerification(
        manager.id,
        "WORK_DAY",
        0,
        revocationReason,
      ),
      expectError("KPI_INVALID_HISTORICAL_CORRECTION"),
    );

    pass("Invalid revocation entity ID rejected");

    const revokedDay =
      await kpiHistoricalCorrectionService.revokeVerification(
        manager.id,
        "WORK_DAY",
        day.id,
        revocationReason,
      );

    assert.equal(
      revokedDay.record.verificationStatus,
      "PENDING",
    );

    assert.equal(revokedDay.record.verifiedById, null);
    assert.equal(revokedDay.record.verifiedAt, null);
    assert.equal(revokedDay.requiresReverification, true);

    pass("Independent work day revocation succeeds");

    const unchangedSnapshot =
      await prisma.kpiPersonnelSnapshot.findUniqueOrThrow({
        where: { id: snapshot.id },
      });

    assert.equal(
      unchangedSnapshot.verificationStatus,
      "VERIFIED",
    );

    pass("Independent revocation preserves snapshot verification");

    const unchangedObligation =
      await prisma.kpiObligation.findUniqueOrThrow({
        where: { id: obligation.id },
      });

    assert.equal(
      unchangedObligation.verificationStatus,
      "VERIFIED",
    );

    pass("Unrelated obligation remains verified");

    await assert.rejects(
      () => kpiHistoricalCorrectionService.revokeVerification(
        manager.id,
        "WORK_DAY",
        day.id,
        revocationReason,
      ),
      expectError("KPI_RECORD_NOT_VERIFIED"),
    );

    pass("Duplicate revocation rejected");

    const revokedObligation =
      await kpiHistoricalCorrectionService.revokeVerification(
        manager.id,
        "OBLIGATION",
        obligation.id,
        revocationReason,
      );

    assert.equal(
      revokedObligation.record.verificationStatus,
      "PENDING",
    );

    assert.equal(
      revokedObligation.record.verifiedById,
      null,
    );

    pass("Independent obligation revocation succeeds");

    const independentHistory =
      await prisma.kpiHistoricalChange.findMany({
        where: {
          snapshotId: snapshot.id,
          reason: revocationReason,
        },
      });

    assert.equal(independentHistory.length, 2);

    for (const event of independentHistory) {
      assert.equal(
        event.action,
        "VERIFICATION_REVOKED",
      );

      assert.equal(event.actorId, manager.id);

      const before =
        event.beforeData as Record<string, unknown>;

      const after =
        event.afterData as Record<string, unknown>;

      assert.equal(before.verificationStatus, "VERIFIED");
      assert.equal(after.verificationStatus, "PENDING");
    }

    pass("Independent revocation audit records preserved");

    const preservedDay =
      await prisma.kpiWorkDay.findUniqueOrThrow({
        where: { id: day.id },
      });

    assert.equal(preservedDay.expectedMinutes, 260);

    pass("Revocation preserves work day target");

    const preservedObligation =
      await prisma.kpiObligation.findUniqueOrThrow({
        where: { id: obligation.id },
      });

    assert.equal(
      preservedObligation.obligationStatus,
      "REQUIRED",
    );

    pass("Revocation preserves obligation status");

    const approvedAgain =
      await kpiVerificationService.verifyWorkDay(
        manager.id,
        day.id,
        note,
      );

    assert.equal(
      approvedAgain.verificationStatus,
      "VERIFIED",
    );

    pass("Revoked work day can be reverified");

    const approvedObligationAgain =
      await kpiVerificationService.verifyObligation(
        manager.id,
        obligation.id,
        note,
      );

    assert.equal(
      approvedObligationAgain.verificationStatus,
      "VERIFIED",
    );

    pass("Revoked obligation can be reverified");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: { status: "CLOSED" },
    });

    await assert.rejects(
      () => kpiHistoricalCorrectionService.revokeVerification(
        manager.id,
        "WORK_DAY",
        day.id,
        revocationReason,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Closed period revocation rejected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "LOCKED",
        lockedAt: new Date(),
      },
    });

    await assert.rejects(
      () => kpiHistoricalCorrectionService.revokeVerification(
        manager.id,
        "OBLIGATION",
        obligation.id,
        revocationReason,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Locked period revocation rejected");

    assert.equal(
      await prisma.kpiHistoricalChange.count({
        where: { snapshotId: snapshot.id },
      }),
      6,
    );

    pass("Rejected revocations do not create audit records");


  } finally {
    if (periodId !== undefined) {
      const current = await prisma.kpiPeriod.findUnique({
        where: { id: periodId },
      });

      if (current?.name === name) {
        await prisma.$transaction(async (tx) => {
          await tx.kpiHistoricalChange.deleteMany({
            where: { snapshot: { periodId } },
          });

          await tx.kpiObligation.deleteMany({
            where: { snapshot: { periodId } },
          });

          await tx.kpiWorkDay.deleteMany({
            where: { snapshot: { periodId } },
          });

          await tx.kpiPersonnelSnapshot.deleteMany({
            where: { periodId },
          });

          await tx.kpiAssignment.deleteMany({
            where: { periodId },
          });

          await tx.kpiPeriod.delete({
            where: { id: periodId },
          });
        });
      }
    }

    for (const actor of temporaryUsers) {
      await prisma.$transaction(async (tx) => {
        const current = await tx.user.findUnique({
          where: { id: actor.id },
          select: { email: true },
        });

        if (current?.email !== actor.email) {
          return;
        }

        await tx.userPermission.deleteMany({
          where: { userId: actor.id },
        });

        await tx.user.delete({
          where: { id: actor.id },
        });
      });
    }

    console.log(
      "Temporary historical correction records cleaned up.",
    );
  }

  console.log(
    `\n${passed} KPI historical correction integration checks passed.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });