import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../config/env.js";

import {
  kpiPeriodService,
} from "../services/kpi-period.service.js";

import {
  kpiAssignmentService,
} from "../services/kpi-assignment.service.js";

import {
  kpiPersonnelSnapshotService,
} from "../services/kpi-personnel-snapshot.service.js";

import {
  kpiObligationService,
  type CreateKpiObligationInput,
} from "../services/kpi-obligation.service.js";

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
  const name = `KPI OBLIGATION TEST ${randomUUID()}`;

  let periodId: number | undefined;
  let passed = 0;

  const pass = (name: string) => {
    passed++;
    console.log(`PASS: ${name}`);
  };

  try {
    const period = await kpiPeriodService.create({
      name,
      startDate: "2026-08-01",
      endDate: "2026-08-31",
    });

    periodId = period.id;

    const assignments =
      await kpiAssignmentService.replaceAssignments(
        userId,
        period.id,
        [{
          criterionCode: "SALES_VISIT_TOTAL_COUNT",
          targetValue: 20,
          weight: 100,
        }],
      );

    assert.equal(assignments.length, 1);

    const assignment = assignments[0]!;

    const snapshot =
      await kpiPersonnelSnapshotService.createPending(
        userId,
        period.id,
      );

    const input: CreateKpiObligationInput = {
      assignmentId: assignment.id,
      validFrom: "2026-08-01",
      validUntil: "2026-08-15",
      obligationStatus: "REQUIRED",
    };

    const obligation =
      await kpiObligationService.createPending(
        snapshot.id,
        input,
      );

    assert.equal(obligation.snapshotId, snapshot.id);
    assert.equal(obligation.assignmentId, assignment.id);

    pass("Obligation created for correct assignment");

    assert.equal(
      obligation.obligationStatus,
      "REQUIRED",
    );

    pass("Required obligation recorded");

    assert.equal(
      obligation.verificationStatus,
      "PENDING",
    );

    assert.equal(obligation.verifiedAt, null);
    assert.equal(obligation.verifiedById, null);

    pass("Automatic verification prevented");

    const second =
      await kpiObligationService.createPending(
        snapshot.id,
        {
          ...input,
          validFrom: "2026-08-16",
          validUntil: "2026-08-31",
          obligationStatus: "NOT_REQUIRED",
        },
      );

    assert.equal(
      second.obligationStatus,
      "NOT_REQUIRED",
    );

    pass("Non-required obligation recorded");

    const listed =
      await kpiObligationService.list(snapshot.id);

    assert.equal(listed.length, 2);

    pass("Obligations retrieved");

    await assert.rejects(
      () => kpiObligationService.createPending(
        snapshot.id,
        input,
      ),
      /Overlapping obligation date range/,
    );

    pass("Duplicate date range rejected");

    await assert.rejects(
      () => kpiObligationService.createPending(
        snapshot.id,
        {
          ...input,
          validFrom: "2026-08-10",
          validUntil: "2026-08-20",
        },
      ),
      /Overlapping obligation date range/,
    );

    pass("Overlapping date range rejected");

    await assert.rejects(
      () => kpiObligationService.createPending(
        snapshot.id,
        {
          ...input,
          validFrom: "2026-07-31",
        },
      ),
      /inside the KPI period/,
    );

    pass("Date before period rejected");

    await assert.rejects(
      () => kpiObligationService.createPending(
        snapshot.id,
        {
          ...input,
          validUntil: "2026-09-01",
        },
      ),
      /inside the KPI period/,
    );

    pass("Date after period rejected");

    assert.throws(
      () => kpiObligationService.validateInput({
        ...input,
        validFrom: "2026-08-20",
      }),
      /Invalid obligation date range/,
    );

    pass("Reversed dates rejected");

    assert.throws(
      () => kpiObligationService.validateInput({
        ...input,
        validFrom: "2026-02-30",
      }),
      /Invalid obligation date/,
    );

    pass("Invalid calendar date rejected");

    assert.throws(
      () => kpiObligationService.validateInput({
        ...input,
        assignmentId: 0,
      }),
      /Invalid assignment ID/,
    );

    pass("Invalid assignment ID rejected");

    assert.throws(
      () => kpiObligationService.validateInput({
        ...input,
        obligationStatus:
          "UNKNOWN" as CreateKpiObligationInput["obligationStatus"],
      }),
      /Invalid obligation status/,
    );

    pass("Invalid obligation status rejected");

    await assert.rejects(
      () => kpiObligationService.createPending(
        0,
        input,
      ),
      /Invalid snapshot ID/,
    );

    pass("Invalid snapshot ID rejected");

    const foreignAssignment =
      await prisma.kpiAssignment.findFirst({
        where: {
          periodId: { not: period.id },
          isActive: true,
          definition: { isActive: true },
        },
      });

    assert.ok(
      foreignAssignment,
      "Existing KPI test assignment required.",
    );

    await assert.rejects(
      () => kpiObligationService.createPending(
        snapshot.id,
        {
          ...input,
          assignmentId: foreignAssignment.id,
        },
      ),
      /same employee and period/,
    );

    pass("Cross-period assignment rejected");

    const anotherUser =
      await prisma.user.findFirst({
        where: {
          id: { not: userId },
          isActive: true,
        },
        select: { id: true },
      });

    assert.ok(anotherUser);

    const anotherSnapshot =
      await kpiPersonnelSnapshotService.createPending(
        anotherUser.id,
        period.id,
      );

    await assert.rejects(
      () => kpiObligationService.createPending(
        anotherSnapshot.id,
        input,
      ),
      /same employee and period/,
    );

    pass("Cross-employee assignment rejected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: { status: "CLOSED" },
    });

    await assert.rejects(
      () => kpiObligationService.createPending(
        snapshot.id,
        input,
      ),
      /not editable/,
    );

    pass("Closed period protected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "LOCKED",
        lockedAt: new Date(),
      },
    });

    await assert.rejects(
      () => kpiObligationService.createPending(
        snapshot.id,
        input,
      ),
      /not editable/,
    );

    pass("Locked period protected");

    const preserved =
      await kpiObligationService.list(snapshot.id);

    assert.equal(preserved.length, 2);

    assert.ok(
      preserved.every(
        (item) =>
          item.verificationStatus === "PENDING",
      ),
    );

    pass("Existing obligations preserved");

  } finally {
    if (periodId !== undefined) {
      const temporaryPeriod =
        await prisma.kpiPeriod.findUnique({
          where: { id: periodId },
        });

      if (temporaryPeriod?.name === name) {
        await prisma.$transaction(async (tx) => {
          await tx.kpiObligation.deleteMany({
            where: {
              snapshot: { periodId },
            },
          });

          await tx.kpiWorkDay.deleteMany({
            where: {
              snapshot: { periodId },
            },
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

        console.log(
          "Temporary obligation test records cleaned up.",
        );
      }
    }
  }

  console.log(
    `\n${passed} KPI obligation checks passed.`,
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