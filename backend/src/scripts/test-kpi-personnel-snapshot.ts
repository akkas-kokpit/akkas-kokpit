import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/env.js";

import {
  kpiPersonnelSnapshotService,
} from "../services/kpi-personnel-snapshot.service.js";

import {
  kpiPeriodService,
} from "../services/kpi-period.service.js";

async function main() {
  const database = new URL(
    process.env.DATABASE_URL ?? "",
  );

  if (
    !["localhost", "127.0.0.1"].includes(
      database.hostname,
    ) ||
    database.port !== "5435" ||
    database.pathname !== "/akkas_kokpit_test"
  ) {
    throw new Error(
      "Only local test database is allowed.",
    );
  }

  const userId = 75;

  const name = `KPI SNAPSHOT TEST ${randomUUID()}`;

  let periodId: number | undefined;
  let passed = 0;

  const pass = (name: string) => {
    passed++;
    console.log(`PASS: ${name}`);
  };

  try {
    const period = await kpiPeriodService.create({
      name,
      startDate: "2026-09-01",
      endDate: "2026-09-30",
    });

    periodId = period.id;

    const before =
      await kpiPersonnelSnapshotService.get(
        userId,
        period.id,
      );

    assert.equal(before, null);

    pass("Missing snapshot returns null");

    const snapshot =
      await kpiPersonnelSnapshotService.createPending(
        userId,
        period.id,
      );

    assert.equal(snapshot.userId, userId);
    assert.equal(snapshot.periodId, period.id);

    pass("Snapshot created for correct employee and period");

    assert.equal(
      snapshot.verificationStatus,
      "PENDING",
    );

    assert.equal(snapshot.verifiedAt, null);
    assert.equal(snapshot.verifiedById, null);

    pass("Snapshot requires historical verification");

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        firstName: true,
        lastName: true,
      },
    });

    assert.equal(
      snapshot.employeeName,
      `${user.firstName} ${user.lastName}`.trim(),
    );

    pass("Employee name captured correctly");

    for (const value of [
      snapshot.teamSnapshot,
      snapshot.permissionSnapshot,
      snapshot.scheduleSnapshot,
    ]) {
      assert.ok(value);

      assert.equal(
        typeof value,
        "object",
      );

      assert.ok(!Array.isArray(value));

      const data = value as Record<string, unknown>;

      assert.equal(
        data.source,
        "CURRENT_STATE",
      );

      assert.equal(
        data.historicalVerified,
        false,
      );

      assert.equal(
        typeof data.capturedAt,
        "string",
      );
    }

    pass("Current state is not treated as historical fact");

    const repeated =
      await kpiPersonnelSnapshotService.createPending(
        userId,
        period.id,
      );

    assert.equal(repeated.id, snapshot.id);

    pass("Duplicate snapshot prevented");

    assert.deepEqual(repeated, snapshot);

    pass("Existing snapshot remains unchanged");

    const loaded =
      await kpiPersonnelSnapshotService.get(
        userId,
        period.id,
      );

    assert.ok(loaded);
    assert.equal(loaded.id, snapshot.id);

    pass("Snapshot retrieved successfully");

    assert.equal(loaded.obligations.length, 0);
    assert.equal(loaded.workDays.length, 0);

    pass("No automatic obligations generated");

    await assert.rejects(
      () =>
        kpiPersonnelSnapshotService.createPending(
          0,
          period.id,
        ),
      /Invalid employee ID/,
    );

    pass("Invalid employee ID rejected");

    await assert.rejects(
      () =>
        kpiPersonnelSnapshotService.createPending(
          userId,
          0,
        ),
      /Invalid period ID/,
    );

    pass("Invalid period ID rejected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: { status: "CLOSED" },
    });

    await assert.rejects(
      () =>
        kpiPersonnelSnapshotService.createPending(
          userId,
          period.id,
        ),
      /not editable/,
    );

    pass("Closed period snapshot changes rejected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "LOCKED",
        lockedAt: new Date(),
      },
    });

    await assert.rejects(
      () =>
        kpiPersonnelSnapshotService.createPending(
          userId,
          period.id,
        ),
      /not editable/,
    );

    pass("Locked period snapshot changes rejected");

    const preserved =
      await kpiPersonnelSnapshotService.get(
        userId,
        period.id,
      );

    assert.ok(preserved);
    assert.equal(preserved.id, snapshot.id);

    assert.equal(
      preserved.verificationStatus,
      "PENDING",
    );

    pass("Locked period snapshot preserved");

    console.log({
      userId,
      periodId: period.id,
      snapshotId: snapshot.id,
      verificationStatus:
        snapshot.verificationStatus,
      employmentStartDate:
        snapshot.employmentStartDate,
      employmentEndDate:
        snapshot.employmentEndDate,
      workType: snapshot.workType,
      historicalVerified: false,
    });

    console.log(
      `\n${passed} KPI personnel snapshot checks passed.`,
    );

  } finally {
    if (periodId !== undefined) {
      const temporaryPeriod =
        await prisma.kpiPeriod.findUnique({
          where: { id: periodId },
        });

      if (
        temporaryPeriod &&
        temporaryPeriod.name === name
      ) {
        await prisma.$transaction([
          prisma.kpiPersonnelSnapshot.deleteMany({
            where: { periodId },
          }),

          prisma.kpiPeriod.delete({
            where: { id: periodId },
          }),
        ]);

        console.log(
          "Temporary snapshot test records cleaned up.",
        );
      }
    }
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });