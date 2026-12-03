import { kpiCalendarGenerationService } from "../services/kpi-calendar-generation.service.js";
import {
  kpiHistoricalContextService,
  type KpiHistoricalContextInput,
} from "../services/kpi-historical-context.service.js";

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

    // Reopen temporary test period only.
    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "OPEN",
        lockedAt: null,
      },
    });

    const contextSnapshot =
      await prisma.kpiPersonnelSnapshot.findUniqueOrThrow({
        where: { id: snapshot.id },
      });

    const version =
      contextSnapshot.updatedAt.toISOString();

    const historicalContext: KpiHistoricalContextInput = {
      reason:
        "Historical team and schedule information reviewed.",
      slices: [
        {
          validFrom: "2026-04-01",
          validUntil: "2026-04-15",
          teams: [
            {
              id: 1,
              name: "Synthetic Sales Team",
              managerId: manager.id,
            },
          ],
          permissions: [
            "pdks:manage",
            "sales-visits:write",
          ],
          workType: "PART_TIME",
          workingWeekdays: [1, 2, 3, 4, 5],
          dailyTargetMinutes: 260,
          evidence:
            "Synthetic historical sales department records.",
        },
        {
          validFrom: "2026-04-16",
          validUntil: "2026-04-30",
          teams: [
            {
              id: 2,
              name: "Synthetic Incentives Team",
              managerId: manager.id,
            },
          ],
          permissions: [
            "pdks:manage",
            "checkup:manage",
            "my-report:write",
          ],
          workType: "PART_TIME",
          workingWeekdays: [1, 2, 3, 4, 5],
          dailyTargetMinutes: 300,
          evidence:
            "Synthetic historical incentives department records.",
        },
      ],
    };

    await assert.rejects(
      () => kpiHistoricalContextService.savePending(
        viewer.id,
        snapshot.id,
        historicalContext,
        version,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized historical context update rejected");

    await assert.rejects(
      () => kpiHistoricalContextService.savePending(
        managerOnly.id,
        snapshot.id,
        historicalContext,
        version,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Management permission alone cannot update context");

    await assert.rejects(
      () => kpiHistoricalContextService.savePending(
        employee.id,
        snapshot.id,
        historicalContext,
        version,
      ),
      expectError("KPI_SELF_APPROVAL_FORBIDDEN"),
    );

    pass("Self historical context update rejected");

    await assert.rejects(
      () => kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        historicalContext,
        "invalid-version",
      ),
      expectError("KPI_INVALID_HISTORICAL_CONTEXT"),
    );

    pass("Invalid record version rejected");

    await assert.rejects(
      () => kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        historicalContext,
        "2020-01-01T00:00:00.000Z",
      ),
      expectError("KPI_CORRECTION_CONFLICT"),
    );

    pass("Outdated record version rejected");

    await assert.rejects(
      () => kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        {
          ...historicalContext,
          slices: [
            {
              ...historicalContext.slices[0]!,
              validFrom: "2026-03-31",
            },
          ],
        },
        version,
      ),
      expectError("KPI_INVALID_HISTORICAL_CONTEXT"),
    );

    pass("Context outside employment period rejected");

    const beforeContextHistory =
      await prisma.kpiHistoricalChange.count({
        where: { snapshotId: snapshot.id },
      });

    assert.equal(beforeContextHistory, 6);

    pass("Rejected context changes create no audit records");

    const savedContext =
      await kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        historicalContext,
        version,
      );

    assert.equal(
      savedContext.snapshot.verificationStatus,
      "PENDING",
    );

    pass("Historical context saved successfully");

    assert.equal(savedContext.hasFullCoverage, true);
    assert.equal(savedContext.coveredDayCount, 30);
    assert.equal(savedContext.missingDates.length, 0);

    pass("Complete employment period coverage recorded");

    const teamContext =
      savedContext.snapshot.teamSnapshot as {
        source: string;
        schemaVersion: number;
        historicalVerified: boolean;
        recordedById: number;
        slices: {
          teams: { name: string }[];
        }[];
      };

    assert.equal(
      teamContext.source,
      "MANUAL_HISTORICAL",
    );

    assert.equal(teamContext.schemaVersion, 1);
    assert.equal(teamContext.recordedById, manager.id);

    pass("Historical context source and author recorded");

    assert.equal(
      teamContext.historicalVerified,
      false,
    );

    pass("Saved historical context is not automatically verified");

    assert.equal(
      teamContext.slices[0]?.teams[0]?.name,
      "Synthetic Sales Team",
    );

    assert.equal(
      teamContext.slices[1]?.teams[0]?.name,
      "Synthetic Incentives Team",
    );

    pass("Historical team transitions preserved");

    const permissionContext =
      savedContext.snapshot.permissionSnapshot as {
        historicalVerified: boolean;
        slices: { permissions: string[] }[];
      };

    assert.equal(
      permissionContext.historicalVerified,
      false,
    );

    assert.ok(
      permissionContext.slices[0]?.permissions.includes(
        "sales-visits:write",
      ),
    );

    assert.ok(
      !permissionContext.slices[1]?.permissions.includes(
        "sales-visits:write",
      ),
    );

    assert.ok(
      permissionContext.slices[1]?.permissions.includes(
        "checkup:manage",
      ),
    );

    pass("Historical permission transitions preserved");

    const scheduleContext =
      savedContext.snapshot.scheduleSnapshot as {
        historicalVerified: boolean;
        slices: {
          dailyTargetMinutes: number;
          workType: string;
        }[];
      };

    assert.equal(
      scheduleContext.historicalVerified,
      false,
    );

    assert.equal(
      scheduleContext.slices[0]?.dailyTargetMinutes,
      260,
    );

    assert.equal(
      scheduleContext.slices[1]?.dailyTargetMinutes,
      300,
    );

    pass("Historical schedule transitions preserved");

    assert.equal(
      savedContext.revokedObligationCount,
      1,
    );

    assert.equal(
      savedContext.revokedWorkDayCount,
      1,
    );

    pass("Context update revokes dependent verifications");

    const contextObligation =
      await prisma.kpiObligation.findUniqueOrThrow({
        where: { id: obligation.id },
      });

    const contextDay =
      await prisma.kpiWorkDay.findUniqueOrThrow({
        where: { id: day.id },
      });

    assert.equal(
      contextObligation.verificationStatus,
      "PENDING",
    );

    assert.equal(
      contextDay.verificationStatus,
      "PENDING",
    );

    assert.equal(contextDay.verifiedById, null);
    assert.equal(contextObligation.verifiedById, null);

    pass("Dependent verification metadata cleared");

    const contextAudit =
      await prisma.kpiHistoricalChange.findMany({
        where: {
          snapshotId: snapshot.id,
          reason: historicalContext.reason,
        },
      });

    assert.equal(contextAudit.length, 3);

    pass("Context correction and dependent revocations audited");

    const contextCorrection = contextAudit.find(
      (item) => item.entityType === "PERSONNEL_SNAPSHOT",
    );

    assert.ok(contextCorrection);

    const oldContext =
      contextCorrection.beforeData as {
        teamSnapshot: { source: string };
      };

    const newContext =
      contextCorrection.afterData as {
        teamSnapshot: { source: string };
      };

    assert.equal(
      oldContext.teamSnapshot.source,
      "CURRENT_STATE",
    );

    assert.equal(
      newContext.teamSnapshot.source,
      "MANUAL_HISTORICAL",
    );

    pass("Previous context preserved in audit history");

    await assert.rejects(
      () => kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        historicalContext,
        version,
      ),
      expectError("KPI_CORRECTION_CONFLICT"),
    );

    pass("Old version cannot overwrite saved historical context");

    const incompleteContext =
      await kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        {
          ...historicalContext,
          slices: [historicalContext.slices[0]!],
          reason: "Partial historical context for coverage review.",
        },
        savedContext.snapshot.updatedAt.toISOString(),
      );

    assert.equal(
      incompleteContext.hasFullCoverage,
      false,
    );

    assert.equal(
      incompleteContext.coveredDayCount,
      15,
    );

    assert.equal(
      incompleteContext.missingDates.length,
      15,
    );

    assert.equal(
      incompleteContext.missingDates[0],
      "2026-04-16",
    );

    pass("Incomplete historical context remains identifiable");

    assert.equal(
      incompleteContext.snapshot.verificationStatus,
      "PENDING",
    );

    pass("Incomplete historical context stays pending");

    const actualMemberships =
      await prisma.teamMember.count({
        where: { userId: employee.id },
      });

    assert.equal(actualMemberships, 0);

    pass("Real employee team memberships unchanged");

    const actualPermissions =
      await prisma.userPermission.findMany({
        where: { userId: employee.id },
      });

    assert.deepEqual(
      actualPermissions.map(
        (item) => item.permission,
      ).sort(),
      [
        "kpi:view",
        "kpi:manage",
        "kpi:verify",
      ].sort(),
    );

    pass("Real employee permissions unchanged");

    const actualSchedule =
      await prisma.pdksWorkSchedule.findUnique({
        where: { userId: employee.id },
      });

    assert.equal(actualSchedule, null);

    pass("Real employee work schedule unchanged");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: { status: "CLOSED" },
    });

    await assert.rejects(
      () => kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        historicalContext,
        incompleteContext.snapshot.updatedAt.toISOString(),
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Closed period context changes rejected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "LOCKED",
        lockedAt: new Date(),
      },
    });

    await assert.rejects(
      () => kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        historicalContext,
        incompleteContext.snapshot.updatedAt.toISOString(),
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Locked period context changes rejected");

    assert.equal(
      await prisma.kpiHistoricalChange.count({
        where: { snapshotId: snapshot.id },
      }),
      10,
    );

    pass("Historical context audit count remains consistent");

    // Reopen temporary test period only.
    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "OPEN",
        lockedAt: null,
      },
    });

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        manager.id,
        snapshot.id,
        note,
        incompleteContext.snapshot.updatedAt.toISOString(),
      ),
      expectError("KPI_SNAPSHOT_NOT_VERIFIED"),
    );

    pass("Context requires verified personnel snapshot");

    const partialVerifiedSnapshot =
      await kpiVerificationService.verifySnapshot(
        manager.id,
        snapshot.id,
        note,
      );

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        manager.id,
        snapshot.id,
        note,
        partialVerifiedSnapshot.updatedAt.toISOString(),
      ),
      expectError("KPI_HISTORICAL_CONTEXT_INCOMPLETE"),
    );

    pass("Incomplete historical context cannot be verified");

    const completeContext =
      await kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        historicalContext,
        partialVerifiedSnapshot.updatedAt.toISOString(),
      );

    const personnelVerified =
      await kpiVerificationService.verifySnapshot(
        manager.id,
        snapshot.id,
        note,
      );

    const contextVersion =
      personnelVerified.updatedAt.toISOString();

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        viewer.id,
        snapshot.id,
        note,
        contextVersion,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized context verification rejected");

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        managerOnly.id,
        snapshot.id,
        note,
        contextVersion,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Management permission cannot verify context");

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        employee.id,
        snapshot.id,
        note,
        contextVersion,
      ),
      expectError("KPI_SELF_APPROVAL_FORBIDDEN"),
    );

    pass("Self context verification rejected");

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        manager.id,
        snapshot.id,
        note,
        "invalid-version",
      ),
      expectError("KPI_INVALID_HISTORICAL_CONTEXT"),
    );

    pass("Invalid context verification version rejected");

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        manager.id,
        snapshot.id,
        note,
        "2020-01-01T00:00:00.000Z",
      ),
      expectError("KPI_CORRECTION_CONFLICT"),
    );

    pass("Outdated context verification version rejected");

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        manager.id,
        snapshot.id,
        "short",
        contextVersion,
      ),
      expectError("KPI_INVALID_HISTORICAL_CONTEXT"),
    );

    pass("Invalid context verification note rejected");

    const verifiedContext =
      await kpiHistoricalContextService.verifyContext(
        manager.id,
        snapshot.id,
        note,
        contextVersion,
      );

    assert.equal(
      verifiedContext.verificationStatus,
      "VERIFIED",
    );

    pass("Historical context verification succeeds");

    const verifiedSections = [
      verifiedContext.teamSnapshot,
      verifiedContext.permissionSnapshot,
      verifiedContext.scheduleSnapshot,
    ];

    for (const section of verifiedSections) {
      const data =
        section as Record<string, unknown>;

      assert.equal(data.historicalVerified, true);
      assert.equal(
        data.historicalVerifiedById,
        manager.id,
      );
      assert.equal(
        data.historicalVerificationNote,
        note,
      );
      assert.equal(
        typeof data.historicalVerifiedAt,
        "string",
      );
    }

    pass("All historical context verification metadata recorded");

    const checkedContext =
      kpiHistoricalContextService.validateStoredContext({
        ...verifiedContext,
        period,
      });

    assert.equal(checkedContext.hasFullCoverage, true);
    assert.equal(checkedContext.coveredDayCount, 30);

    pass("Verified historical context remains structurally valid");

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        manager.id,
        snapshot.id,
        note,
        verifiedContext.updatedAt.toISOString(),
      ),
      expectError("KPI_ALREADY_VERIFIED"),
    );

    pass("Duplicate historical context verification rejected");

    assert.throws(
      () =>
        kpiHistoricalContextService.validateStoredContext({
          ...verifiedContext,
          period,
          teamSnapshot: {
            source: "CURRENT_STATE",
            historicalVerified: false,
          },
        }),
      expectError("KPI_HISTORICAL_CONTEXT_REQUIRED"),
    );

    pass("Current state cannot be treated as verified history");

    const invalidPermissionContext = {
      ...(verifiedContext.permissionSnapshot as
        Record<string, unknown>),
      slices: [],
    };

    assert.throws(
      () =>
        kpiHistoricalContextService.validateStoredContext({
          ...verifiedContext,
          period,
          permissionSnapshot: invalidPermissionContext,
        }),
      expectError("KPI_INVALID_HISTORICAL_CONTEXT"),
    );

    pass("Invalid stored historical slices rejected");

    const changedSchedule = {
      ...(verifiedContext.scheduleSnapshot as
        Record<string, unknown>),
      coverageEnd: "2026-04-29",
    };

    assert.throws(
      () =>
        kpiHistoricalContextService.validateStoredContext({
          ...verifiedContext,
          period,
          scheduleSnapshot: changedSchedule,
        }),
      expectError(
        "KPI_HISTORICAL_CONTEXT_COVERAGE_MISMATCH",
      ),
    );

    pass("Mismatched historical coverage rejected");

    const employmentCorrection =
      await kpiHistoricalCorrectionService.correctEmployment(
        manager.id,
        snapshot.id,
        {
          employmentStartDate: "2026-04-02",
          employmentEndDate: null,
          workType: "PART_TIME",
          reason:
            "Employment start corrected after historical review.",
        },
      );

    assert.equal(
      employmentCorrection.snapshot.verificationStatus,
      "PENDING",
    );

    pass("Employment correction resets personnel verification");

    const resetSections = [
      employmentCorrection.snapshot.teamSnapshot,
      employmentCorrection.snapshot.permissionSnapshot,
      employmentCorrection.snapshot.scheduleSnapshot,
    ];

    for (const section of resetSections) {
      const data =
        section as Record<string, unknown>;

      assert.equal(data.historicalVerified, false);

      assert.equal(
        data.historicalVerifiedById,
        undefined,
      );

      assert.equal(
        data.historicalVerifiedAt,
        undefined,
      );

      assert.equal(
        data.historicalVerificationNote,
        undefined,
      );
    }

    pass("Employment correction resets historical context verification");

    const preservedTeams =
      employmentCorrection.snapshot.teamSnapshot as {
        slices: unknown[];
      };

    assert.equal(preservedTeams.slices.length, 2);

    pass("Historical context data preserved after verification reset");

    const employmentAudit =
      await prisma.kpiHistoricalChange.findFirstOrThrow({
        where: {
          snapshotId: snapshot.id,
          reason:
            "Employment start corrected after historical review.",
        },
      });

    const oldVerifiedContext =
      employmentAudit.beforeData as {
        teamSnapshot: {
          historicalVerified: boolean;
          historicalVerifiedById: number;
        };
      };

    assert.equal(
      oldVerifiedContext.teamSnapshot.historicalVerified,
      true,
    );

    assert.equal(
      oldVerifiedContext.teamSnapshot.historicalVerifiedById,
      manager.id,
    );

    pass("Previous historical verification preserved in audit");

    const reverifiedEmployment =
      await kpiVerificationService.verifySnapshot(
        manager.id,
        snapshot.id,
        note,
      );

    await assert.rejects(
      () => kpiHistoricalContextService.verifyContext(
        manager.id,
        snapshot.id,
        note,
        reverifiedEmployment.updatedAt.toISOString(),
      ),
      expectError(
        "KPI_HISTORICAL_CONTEXT_COVERAGE_MISMATCH",
      ),
    );

    pass("Changed employment requires updated historical coverage");

    const revisedContext =
      await kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        {
          ...historicalContext,
          slices: [
            {
              ...historicalContext.slices[0]!,
              validFrom: "2026-04-02",
            },
            historicalContext.slices[1]!,
          ],
          reason:
            "Historical coverage adjusted to corrected employment.",
        },
        reverifiedEmployment.updatedAt.toISOString(),
      );

    assert.equal(revisedContext.coveredDayCount, 29);
    assert.equal(revisedContext.hasFullCoverage, true);

    pass("Historical coverage corrected to employment dates");

    const finalPersonnel =
      await kpiVerificationService.verifySnapshot(
        manager.id,
        snapshot.id,
        note,
      );

    const finalContext =
      await kpiHistoricalContextService.verifyContext(
        manager.id,
        snapshot.id,
        note,
        finalPersonnel.updatedAt.toISOString(),
      );

    assert.equal(
      (finalContext.teamSnapshot as
        Record<string, unknown>).historicalVerified,
      true,
    );

    pass("Corrected historical context can be reverified");

    // Calendar generation integration tests.

    await assert.rejects(
      () => kpiCalendarGenerationService.preview(
        viewer.id, snapshot.id,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized calendar preview rejected");

    await assert.rejects(
      () => kpiCalendarGenerationService.preview(
        managerOnly.id, snapshot.id,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Calendar preview requires view-all permission");

    await assert.rejects(
      () => kpiCalendarGenerationService.preview(
        manager.id, 0,
      ),
      expectError("KPI_INVALID_ID"),
    );

    pass("Invalid calendar snapshot ID rejected");

    const initialPreview =
      await kpiCalendarGenerationService.preview(
        manager.id, snapshot.id,
      );

    assert.equal(initialPreview.preview, true);
    assert.equal(initialPreview.canFinalize, false);
    assert.equal(initialPreview.totalDays, 30);

    pass("Verified historical calendar preview generated");

    const firstDay = initialPreview.days.find(
      (item) => item.date === "2026-04-01",
    )!;

    assert.equal(firstDay.proposal.expectedMinutes, 0);
    assert.equal(firstDay.proposal.attendanceRequired, false);
    assert.equal(firstDay.proposal.dailyReportRequired, false);

    pass("Days before corrected employment excluded");

    const unknownDay = initialPreview.days.find(
      (item) => item.date === "2026-04-06",
    )!;

    assert.equal(
      unknownDay.proposal.attendanceRequired,
      null,
    );

    assert.equal(
      unknownDay.proposal.dailyReportRequired,
      null,
    );

    assert.equal(unknownDay.requiresReview, true);

    pass("Unassigned KPI categories do not imply obligations");

    const existingDays =
      await prisma.kpiWorkDay.findMany({
        where: { snapshotId: snapshot.id },
        orderBy: { id: "asc" },
      });

    assert.ok(existingDays.length > 0);

    for (const existing of existingDays) {
      const item = initialPreview.days.find(
        (candidate) =>
          candidate.date ===
            existing.date.toISOString().slice(0, 10),
      )!;

      assert.equal(item.action, "PRESERVE_EXISTING");
      assert.equal(item.existingRecordId, existing.id);
      assert.equal(
        item.existingVerificationStatus,
        existing.verificationStatus,
      );
    }

    pass("Existing work day records marked for preservation");

    const attendanceDefinition =
      await prisma.kpiDefinition.findUniqueOrThrow({
        where: {
          code: "ATTENDANCE_COMPLETION_RATE",
        },
      });

    const reportDefinition =
      await prisma.kpiDefinition.findUniqueOrThrow({
        where: {
          code: "DAILY_REPORT_SUBMISSION_RATE",
        },
      });

    // Direct fixture setup, only for this temporary employee.
    const newAssignments =
      await prisma.$transaction(async (tx) => {
        await tx.kpiAssignment.update({
          where: { id: assignment.id },
          data: { weight: 20 },
        });

        const attendance =
          await tx.kpiAssignment.create({
            data: {
              userId: employee.id,
              periodId: period.id,
              definitionId: attendanceDefinition.id,
              targetValue: 100,
              weight: 40,
            },
          });

        const report =
          await tx.kpiAssignment.create({
            data: {
              userId: employee.id,
              periodId: period.id,
              definitionId: reportDefinition.id,
              targetValue: 100,
              weight: 40,
            },
          });

        return { attendance, report };
      });

    const standardContext =
      await kpiHistoricalContextService.savePending(
        manager.id,
        snapshot.id,
        {
          reason:
            "Synthetic standard calendar integration fixture.",
          slices: [
            {
              ...historicalContext.slices[0]!,
              validFrom: "2026-04-02",
              permissions: [
                "pdks:manage",
                "my-report:write",
              ],
            },
            {
              ...historicalContext.slices[1]!,
              dailyTargetMinutes: 520,
              workType: "FULL_TIME",
            },
          ],
        },
        finalContext.updatedAt.toISOString(),
      );

    await assert.rejects(
      () => kpiCalendarGenerationService.preview(
        manager.id, snapshot.id,
      ),
      expectError("KPI_SNAPSHOT_NOT_VERIFIED"),
    );

    pass("Unverified personnel snapshot blocks preview");

    const calendarPersonnel =
      await kpiVerificationService.verifySnapshot(
        manager.id,
        snapshot.id,
        note,
      );

    await assert.rejects(
      () => kpiCalendarGenerationService.preview(
        manager.id, snapshot.id,
      ),
      expectError("KPI_HISTORICAL_CONTEXT_NOT_VERIFIED"),
    );

    pass("Unverified historical context blocks preview");

    await kpiHistoricalContextService.verifyContext(
      manager.id,
      snapshot.id,
      note,
      calendarPersonnel.updatedAt.toISOString(),
    );

    for (const item of [
      newAssignments.attendance,
      newAssignments.report,
    ]) {
      const pending =
        await kpiObligationService.createPending(
          snapshot.id,
          {
            assignmentId: item.id,
            validFrom: "2026-04-02",
            validUntil: "2026-04-30",
            obligationStatus: "REQUIRED",
          },
        );

      await kpiVerificationService.verifyObligation(
        manager.id,
        pending.id,
        note,
      );
    }

    const assignedPreview =
      await kpiCalendarGenerationService.preview(
        manager.id, snapshot.id,
      );

    const getDay = (
      result: typeof assignedPreview,
      date: string,
    ) => {
      const found = result.days.find(
        (item) => item.date === date,
      );

      assert.ok(found, `Missing calendar day: ${date}`);

      return found;
    };

    const customDay =
      getDay(assignedPreview, "2026-04-06");

    assert.equal(customDay.proposal.expectedMinutes, 260);
    assert.equal(customDay.proposal.attendanceRequired, true);
    assert.equal(customDay.proposal.dailyReportRequired, true);

    pass("Verified custom schedule and obligations integrated");

    const standardDay =
      getDay(assignedPreview, "2026-04-17");

    assert.equal(standardDay.proposal.expectedMinutes, 520);
    assert.equal(standardDay.proposal.dailyReportRequired, true);

    pass("Historical schedule changes applied by date");

    const holiday =
      getDay(assignedPreview, "2026-04-23");

    assert.equal(holiday.proposal.expectedMinutes, 0);
    assert.equal(holiday.proposal.dailyReportRequired, null);

    pass("Public holiday attendance excluded with report review");

    const leaveDate = (date: string) =>
      new Date(`${date}T00:00:00.000Z`);

    const temporaryLeaveIds: number[] = [];

    async function createCalendarLeave(
      date: string,
      status:
        "APPROVED" |
        "PENDING" |
        "REJECTED" |
        "CANCELLED",
      attendanceStatus: string | null,
      leavePeriod:
        "FULL_DAY" |
        "MORNING" |
        "AFTERNOON" |
        "HOURS" = "FULL_DAY",
      startTime: string | null = null,
      endTime: string | null = null,
    ) {
      const created = await prisma.userLeave.create({
        data: {
          userId: employee.id,
          createdById: manager.id,
          type: "ANNUAL",
          status,
          attendanceStatus,
          period: leavePeriod,
          startDate: leaveDate(date),
          endDate: leaveDate(date),
          startTime,
          endTime,
          note: `KPI CALENDAR TEST ${token}`,
        },
      });

      temporaryLeaveIds.push(created.id);

      return created;
    }

    try {
      const full = await createCalendarLeave(
        "2026-04-16", "APPROVED", "OK",
      );

      await createCalendarLeave(
        "2026-04-17", "APPROVED", "VALID",
        "MORNING",
      );

      await createCalendarLeave(
        "2026-04-20", "APPROVED", "OK",
        "AFTERNOON",
      );

      await createCalendarLeave(
        "2026-04-21", "APPROVED", "OK",
        "HOURS", "14:00", "16:00",
      );

      await createCalendarLeave(
        "2026-04-22", "APPROVED", "CONFLICT",
      );

      await createCalendarLeave(
        "2026-04-24", "APPROVED", "WORKED",
      );

      await createCalendarLeave(
        "2026-04-27", "REJECTED", null,
      );

      await createCalendarLeave(
        "2026-04-28", "CANCELLED", null,
      );

      await createCalendarLeave(
        "2026-04-29", "PENDING", null,
      );

      await createCalendarLeave(
        "2026-04-30", "APPROVED", null,
      );

      const beforePreview =
        await prisma.kpiWorkDay.findMany({
          where: { snapshotId: snapshot.id },
          orderBy: { id: "asc" },
        });

      const preview =
        await kpiCalendarGenerationService.preview(
          manager.id, snapshot.id,
        );

      const fullDay = getDay(preview, "2026-04-16");

      assert.equal(fullDay.proposal.expectedMinutes, 0);
      assert.equal(fullDay.proposal.attendanceRequired, false);
      assert.equal(fullDay.proposal.dailyReportRequired, null);
      assert.ok(
        fullDay.leaveDecisions.some(
          (item) =>
            item.id === full.id &&
            item.decision === "APPLY",
        ),
      );

      pass("Real approved full day leave applied");

      assert.equal(
        getDay(preview, "2026-04-17").proposal.expectedMinutes,
        300,
      );

      pass("Real morning leave leaves 300 working minutes");

      assert.equal(
        getDay(preview, "2026-04-20").proposal.expectedMinutes,
        220,
      );

      pass("Real afternoon leave leaves 220 working minutes");

      const hourly = getDay(preview, "2026-04-21");

      assert.equal(hourly.proposal.expectedMinutes, 405);
      assert.equal(hourly.proposal.dailyReportRequired, null);

      pass("Real hourly leave deducts only working minutes");

      const conflict = getDay(preview, "2026-04-22");

      assert.equal(conflict.proposal.expectedMinutes, null);
      assert.equal(conflict.requiresReview, true);

      pass("Real conflicting leave requires review");

      assert.equal(
        getDay(preview, "2026-04-24").proposal.expectedMinutes,
        520,
      );

      pass("Real worked leave does not reduce attendance target");

      for (const date of ["2026-04-27", "2026-04-28"]) {
        const item = getDay(preview, date);

        assert.equal(item.proposal.expectedMinutes, 520);
        assert.equal(item.leaveDecisions.length, 0);
      }

      pass("Rejected and cancelled database leaves excluded");

      assert.equal(
        getDay(preview, "2026-04-29").requiresReview,
        true,
      );

      pass("Pending database leave requires review");

      assert.equal(
        getDay(preview, "2026-04-30").requiresReview,
        true,
      );

      pass("Unchecked database leave requires review");

      const afterPreview =
        await prisma.kpiWorkDay.findMany({
          where: { snapshotId: snapshot.id },
          orderBy: { id: "asc" },
        });

      assert.deepEqual(afterPreview, beforePreview);

      pass("Calendar preview is read-only");

      assert.equal(
        preview.existingDayCount + preview.newDayCount,
        preview.totalDays,
      );

      pass("Calendar generation counters are consistent");

      assert.match(preview.previewToken, /^[a-f0-9]{64}$/);
      pass("Calendar preview token generated");

      const repeatedPreview =
        await kpiCalendarGenerationService.preview(
          manager.id, snapshot.id,
        );

      assert.equal(repeatedPreview.previewToken, preview.previewToken);
      pass("Calendar preview token is stable");

      await assert.rejects(
        () => kpiCalendarGenerationService.createPendingDays(
          manager.id, snapshot.id, "invalid-token",
        ),
        expectError("KPI_INVALID_CALENDAR_PREVIEW_TOKEN"),
      );
      pass("Invalid bulk calendar token rejected");

      await assert.rejects(
        () => kpiCalendarGenerationService.createPendingDays(
          viewer.id, snapshot.id, preview.previewToken,
        ),
        expectError("KPI_PERMISSION_REQUIRED"),
      );
      pass("Unauthorized bulk calendar creation rejected");

      await assert.rejects(
        () => kpiCalendarGenerationService.createPendingDays(
          managerOnly.id, snapshot.id, preview.previewToken,
        ),
        expectError("KPI_PERMISSION_REQUIRED"),
      );
      pass("Bulk calendar requires view-all permission");

      await prisma.userLeave.update({
        where: { id: full.id },
        data: { attendanceStatus: "WORKED" },
      });

      await assert.rejects(
        () => kpiCalendarGenerationService.createPendingDays(
          manager.id, snapshot.id, preview.previewToken,
        ),
        expectError("KPI_CALENDAR_PREVIEW_OUTDATED"),
      );
      pass("Changed leave invalidates calendar preview");

      assert.deepEqual(
        await prisma.kpiWorkDay.findMany({
          where: { snapshotId: snapshot.id },
          orderBy: { id: "asc" },
        }),
        beforePreview,
      );
      pass("Rejected bulk generation creates no records");

      await prisma.userLeave.update({
        where: { id: full.id },
        data: { attendanceStatus: "OK" },
      });

      const freshPreview =
        await kpiCalendarGenerationService.preview(
          manager.id, snapshot.id,
        );

      assert.notEqual(freshPreview.previewToken, preview.previewToken);
      pass("Updated source produces new token");

      const generated =
        await kpiCalendarGenerationService.createPendingDays(
          manager.id, snapshot.id, freshPreview.previewToken,
        );

      assert.equal(generated.createdCount, freshPreview.newDayCount);
      assert.equal(generated.preservedCount, freshPreview.existingDayCount);
      assert.equal(generated.canFinalize, false);
      pass("Bulk calendar creation succeeds");

      const storedDays = await prisma.kpiWorkDay.findMany({
        where: { snapshotId: snapshot.id },
        orderBy: { id: "asc" },
      });

      assert.equal(storedDays.length, freshPreview.totalDays);
      pass("All completed calendar days stored");

      assert.equal(
        new Set(storedDays.map(d => d.date.toISOString())).size,
        storedDays.length,
      );
      pass("Duplicate calendar days prevented");

      for (const previous of beforePreview) {
        assert.deepEqual(
          storedDays.find(d => d.id === previous.id),
          previous,
        );
      }
      pass("Existing work days preserved");

      const previousIds = new Set(beforePreview.map(d => d.id));
      const newDays = storedDays.filter(d => !previousIds.has(d.id));

      for (const day of newDays) {
        assert.equal(day.verificationStatus, "PENDING");
        assert.equal(day.verifiedById, null);
        assert.equal(day.verifiedAt, null);
      }
      pass("Generated calendar days remain pending");

      for (const day of newDays) {
        const proposal = getDay(
          freshPreview,
          day.date.toISOString().slice(0, 10),
        ).proposal;

        assert.equal(day.expectedMinutes, proposal.expectedMinutes);
        assert.equal(day.attendanceRequired, proposal.attendanceRequired);
        assert.equal(day.dailyReportRequired, proposal.dailyReportRequired);
        assert.equal(day.exclusionReason, proposal.exclusionReason ?? null);
      }
      pass("Stored values match calendar preview");

      for (const day of newDays) {
        const metadata = day.teamSnapshot as {
          schemaVersion: number;
          calendarGeneration: {
            source: string;
            previewToken: string;
            generatedById: number;
            sourceFingerprint: string;
            snapshotVersion: string;
          };
        };

        assert.equal(metadata.schemaVersion, 1);
        assert.equal(metadata.calendarGeneration.source, "VERIFIED_HISTORICAL_CONTEXT");
        assert.equal(metadata.calendarGeneration.generatedById, manager.id);
        assert.equal(metadata.calendarGeneration.previewToken, freshPreview.previewToken);
        assert.equal(metadata.calendarGeneration.sourceFingerprint, freshPreview.sourceFingerprint);
        assert.equal(metadata.calendarGeneration.snapshotVersion, freshPreview.snapshotVersion);
      }
      pass("Calendar generation provenance preserved");

      const storedConflict = storedDays.find(
        d => d.date.toISOString().slice(0, 10) === "2026-04-22",
      )!;

      assert.equal(storedConflict.expectedMinutes, null);
      assert.equal(storedConflict.verificationStatus, "PENDING");
      pass("Unresolved leave remains pending");

      await assert.rejects(
        () => kpiCalendarGenerationService.createPendingDays(
          manager.id, snapshot.id, freshPreview.previewToken,
        ),
        expectError("KPI_CALENDAR_PREVIEW_OUTDATED"),
      );
      pass("Consumed preview cannot create duplicates");

      const completedPreview =
        await kpiCalendarGenerationService.preview(
          manager.id, snapshot.id,
        );

      assert.equal(completedPreview.newDayCount, 0);

      const repeatedGeneration =
        await kpiCalendarGenerationService.createPendingDays(
          manager.id, snapshot.id, completedPreview.previewToken,
        );

      assert.equal(repeatedGeneration.createdCount, 0);
      assert.equal(repeatedGeneration.preservedCount, storedDays.length);
      pass("Repeated calendar generation is idempotent");

      assert.deepEqual(
        await prisma.kpiWorkDay.findMany({
          where: { snapshotId: snapshot.id },
          orderBy: { id: "asc" },
        }),
        storedDays,
      );
      pass("Repeated generation leaves database unchanged");


      await prisma.kpiPeriod.update({
        where: { id: period.id },
        data: { status: "CLOSED" },
      });

      await assert.rejects(
        () => kpiCalendarGenerationService.preview(
          manager.id, snapshot.id,
        ),
        expectError("KPI_PERIOD_NOT_EDITABLE"),
      );

      pass("Closed period blocks calendar generation");

      await prisma.kpiPeriod.update({
        where: { id: period.id },
        data: { status: "OPEN" },
      });

    } finally {
      await prisma.userLeave.deleteMany({
        where: {
          id: { in: temporaryLeaveIds },
          userId: employee.id,
          note: `KPI CALENDAR TEST ${token}`,
        },
      });
    }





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