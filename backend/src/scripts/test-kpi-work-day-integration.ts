import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { hashPassword } from "../utils/password.js";

import { kpiPeriodService } from "../services/kpi-period.service.js";
import { kpiPersonnelSnapshotService } from "../services/kpi-personnel-snapshot.service.js";
import { kpiVerificationService } from "../services/kpi-verification.service.js";

import {
  kpiWorkDayService,
  type KpiWorkDayInput,
} from "../services/kpi-work-day.service.js";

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
  const name = `KPI WORK DAY TEST ${token}`;
  const temporaryUsers: { id: number; email: string }[] = [];

  let periodId: number | undefined;
  let passed = 0;

  function pass(name: string) {
    passed++;
    console.log(`PASS: ${name}`);
  }

  const expectError = (code: string) =>
    (error: unknown) =>
      error instanceof AppError && error.code === code;

  const note = "Synthetic historical work day integration test.";

  async function createActor(
    label: string,
    permissions: string[],
  ) {
    const email = `kpi-test-${label}-${token}@example.invalid`;
    const passwordHash = await hashPassword(randomUUID());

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
          data: { userId: user.id, permission },
        });
      }

      return user;
    });

    temporaryUsers.push(actor);
    return actor;
  }

  const base: KpiWorkDayInput = {
    date: "2026-05-04",
    attendanceRequired: true,
    expectedMinutes: 520,
    dailyReportRequired: true,
  };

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

    const period = await kpiPeriodService.create({
      name,
      startDate: "2026-05-01",
      endDate: "2026-05-31",
    });

    periodId = period.id;

    const snapshot =
      await kpiPersonnelSnapshotService.createPending(
        employee.id,
        period.id,
      );

    await assert.rejects(
      () => kpiWorkDayService.savePending(
        viewer.id, snapshot.id, base,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized creation rejected");

    await assert.rejects(
      () => kpiWorkDayService.savePending(
        employee.id, snapshot.id, base,
      ),
      expectError("KPI_SELF_EDIT_FORBIDDEN"),
    );

    pass("Self work day editing rejected");

    const day = await kpiWorkDayService.savePending(
      manager.id, snapshot.id, base,
    );

    assert.equal(day.expectedMinutes, 520);
    assert.equal(day.attendanceRequired, true);
    assert.equal(day.dailyReportRequired, true);

    pass("Work day created successfully");

    assert.equal(day.verificationStatus, "PENDING");
    assert.equal(day.verifiedAt, null);
    assert.equal(day.verifiedById, null);

    pass("New work day starts as pending");

    const updated = await kpiWorkDayService.savePending(
      manager.id,
      snapshot.id,
      { ...base, expectedMinutes: 260 },
    );

    assert.equal(updated.id, day.id);
    assert.equal(updated.expectedMinutes, 260);

    pass("Pending work day updated without duplication");

    const ownDays = await kpiWorkDayService.list(
      employee.id, snapshot.id,
    );

    assert.equal(ownDays.length, 1);
    assert.equal(ownDays[0]?.id, day.id);

    pass("Employee can read own work days");

    await assert.rejects(
      () => kpiWorkDayService.list(
        viewer.id, snapshot.id,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized employee data access rejected");

    const managerDays = await kpiWorkDayService.list(
      manager.id, snapshot.id,
    );

    assert.equal(managerDays.length, 1);

    pass("Manager can read employee work days");

    await assert.rejects(
      () => kpiWorkDayService.savePending(
        manager.id, snapshot.id,
        { ...base, date: "2026-04-30" },
      ),
      expectError("KPI_INVALID_WORK_DAY"),
    );

    pass("Date before period rejected");

    await assert.rejects(
      () => kpiWorkDayService.savePending(
        manager.id, snapshot.id,
        { ...base, date: "2026-06-01" },
      ),
      expectError("KPI_INVALID_WORK_DAY"),
    );

    pass("Date after period rejected");

    await assert.rejects(
      () => kpiVerificationService.verifyWorkDay(
        viewer.id, day.id, note,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized verification rejected");

    await assert.rejects(
      () => kpiVerificationService.verifyWorkDay(
        employee.id, day.id, note,
      ),
      expectError("KPI_SELF_APPROVAL_FORBIDDEN"),
    );

    pass("Self verification rejected");

    await assert.rejects(
      () => kpiVerificationService.verifyWorkDay(
        manager.id, day.id, note,
      ),
      expectError("KPI_SNAPSHOT_NOT_VERIFIED"),
    );

    pass("Work day requires verified snapshot");

    // Synthetic data for temporary snapshot only.
    await prisma.kpiPersonnelSnapshot.update({
      where: { id: snapshot.id },
      data: {
        employmentStartDate: new Date("2026-05-04T00:00:00Z"),
        employmentEndDate: null,
        workType: "FULL_TIME",
      },
    });

    await kpiVerificationService.verifySnapshot(
      manager.id, snapshot.id, note,
    );

    const unknown = await kpiWorkDayService.savePending(
      manager.id,
      snapshot.id,
      {
        date: "2026-05-05",
        attendanceRequired: null,
        expectedMinutes: null,
        dailyReportRequired: null,
      },
    );

    await assert.rejects(
      () => kpiVerificationService.verifyWorkDay(
        manager.id, unknown.id, note,
      ),
      expectError("KPI_WORK_DAY_DATA_INCOMPLETE"),
    );

    pass("Unknown work day cannot be verified");

    const beforeEmployment =
      await kpiWorkDayService.savePending(
        manager.id,
        snapshot.id,
        { ...base, date: "2026-05-02" },
      );

    await assert.rejects(
      () => kpiVerificationService.verifyWorkDay(
        manager.id, beforeEmployment.id, note,
      ),
      expectError("KPI_WORK_DAY_OUTSIDE_EMPLOYMENT"),
    );

    pass("Required day outside employment rejected");

    const verified =
      await kpiVerificationService.verifyWorkDay(
        manager.id, day.id, note,
      );

    assert.equal(verified.verificationStatus, "VERIFIED");

    pass("Authorized work day verification succeeds");

    assert.equal(verified.verifiedById, manager.id);
    assert.ok(verified.verifiedAt instanceof Date);
    assert.equal(verified.verificationNote, note);

    pass("Verification audit information recorded");

    await assert.rejects(
      () => kpiVerificationService.verifyWorkDay(
        manager.id, day.id, note,
      ),
      expectError("KPI_ALREADY_VERIFIED"),
    );

    pass("Duplicate verification rejected");

    await assert.rejects(
      () => kpiWorkDayService.savePending(
        manager.id, snapshot.id, base,
      ),
      expectError("KPI_WORK_DAY_ALREADY_VERIFIED"),
    );

    pass("Verified work day cannot be overwritten");

    const preserved = await prisma.kpiWorkDay.findUniqueOrThrow({
      where: { id: day.id },
    });

    assert.equal(preserved.expectedMinutes, 260);
    assert.equal(preserved.verificationStatus, "VERIFIED");

    pass("Verified work day data preserved");

    const holiday = await kpiWorkDayService.savePending(
      manager.id,
      snapshot.id,
      {
        date: "2026-05-19",
        attendanceRequired: false,
        expectedMinutes: 0,
        dailyReportRequired: false,
        exclusionReason: "Synthetic public holiday",
      },
    );

    const verifiedHoliday =
      await kpiVerificationService.verifyWorkDay(
        manager.id, holiday.id, note,
      );

    assert.equal(verifiedHoliday.verificationStatus, "VERIFIED");
    assert.equal(verifiedHoliday.expectedMinutes, 0);

    pass("Non-required work day can be verified");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: { status: "CLOSED" },
    });

    await assert.rejects(
      () => kpiWorkDayService.savePending(
        manager.id, snapshot.id, base,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Closed period editing rejected");

    await assert.rejects(
      () => kpiVerificationService.verifyWorkDay(
        manager.id, unknown.id, note,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Closed period verification rejected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "LOCKED",
        lockedAt: new Date(),
      },
    });

    await assert.rejects(
      () => kpiWorkDayService.savePending(
        manager.id, snapshot.id, base,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Locked period editing rejected");

    await assert.rejects(
      () => kpiVerificationService.verifyWorkDay(
        manager.id, unknown.id, note,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Locked period verification rejected");

  } finally {
    if (periodId !== undefined) {
      const current = await prisma.kpiPeriod.findUnique({
        where: { id: periodId },
      });

      if (current?.name === name) {
        await prisma.$transaction(async (tx) => {
          await tx.kpiWorkDay.deleteMany({
            where: { snapshot: { periodId } },
          });

          await tx.kpiPersonnelSnapshot.deleteMany({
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

    console.log("Temporary work day records and users cleaned up.");
  }

  console.log(
    `\n${passed} KPI work day integration checks passed.`,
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