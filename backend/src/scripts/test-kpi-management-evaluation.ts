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
  kpiEvaluationService,
} from "../services/kpi-evaluation.service.js";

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
  let periodId: number | undefined;
  let passed = 0;

  const pass = (name: string) => {
    passed++;
    console.log(`PASS: ${name}`);
  };

  const name = `KPI TEMP TEST ${randomUUID()}`;

  try {
    const period = await kpiPeriodService.create({
      name,
      startDate: "2026-10-01",
      endDate: "2026-10-31",
    });

    periodId = period.id;

    assert.equal(period.status, "OPEN");
    pass("Period created in database");

    const loaded = await kpiPeriodService.get(
      periodId,
    );

    assert.equal(loaded.id, periodId);
    pass("Period retrieved");

    await assert.rejects(
      () => kpiPeriodService.create({
        name: "Duplicate test",
        startDate: "2026-10-01",
        endDate: "2026-10-31",
      }),
      /already exists/,
    );

    pass("Duplicate period rejected");

    const renamed = await kpiPeriodService.rename(
      periodId,
      `${name} RENAMED`,
    );

    assert.equal(
      renamed.name,
      `${name} RENAMED`,
    );

    pass("Period renamed");

    const assignments =
      await kpiAssignmentService.replaceAssignments(
        userId,
        periodId,
        [
          {
            criterionCode:
              "ATTENDANCE_COMPLETION_RATE",
            targetValue: 100,
            weight: 40,
          },
          {
            criterionCode:
              "DAILY_REPORT_SUBMISSION_RATE",
            targetValue: 100,
            weight: 30,
          },
          {
            criterionCode:
              "SALES_VISIT_TOTAL_COUNT",
            targetValue: 20,
            weight: 30,
          },
        ],
      );

    assert.equal(assignments.length, 3);
    pass("Employee assignments created");

    assert.equal(
      assignments.reduce(
        (sum, item) => sum + Number(item.weight),
        0,
      ),
      100,
    );

    pass("Database weights total 100");

    const updated =
      await kpiAssignmentService.replaceAssignments(
        userId,
        periodId,
        [
          {
            criterionCode:
              "ATTENDANCE_COMPLETION_RATE",
            targetValue: 95,
            weight: 60,
          },
          {
            criterionCode:
              "DAILY_REPORT_SUBMISSION_RATE",
            targetValue: 90,
            weight: 40,
          },
        ],
      );

    assert.equal(updated.length, 2);
    pass("Assignment set replaced");

    const attendance = updated.find(
      (item) =>
        item.definition.code ===
        "ATTENDANCE_COMPLETION_RATE",
    );

    assert.ok(attendance);
    assert.equal(Number(attendance.targetValue), 95);
    assert.equal(Number(attendance.weight), 60);

    pass("Target and weight updated");

    const inactive =
      await prisma.kpiAssignment.findFirst({
        where: {
          userId,
          periodId,
          definition: {
            code: "SALES_VISIT_TOTAL_COUNT",
          },
        },
      });

    assert.ok(inactive);
    assert.equal(inactive.isActive, false);

    pass("Removed criterion retained as inactive");

    await assert.rejects(
      () => kpiAssignmentService.replaceAssignments(
        userId,
        period.id,
        [
          {
            criterionCode:
              "ATTENDANCE_COMPLETION_RATE",
            targetValue: 100,
            weight: 80,
          },
        ],
      ),
      /weights must total 100/,
    );

    pass("Invalid assignment update rejected");

    const preserved =
      await kpiAssignmentService.list(
        userId,
        periodId,
      );

    assert.equal(preserved.length, 2);

    assert.equal(
      preserved.reduce(
        (sum, item) => sum + Number(item.weight),
        0,
      ),
      100,
    );

    pass("Existing assignments preserved");

    const preview =
      await kpiEvaluationService.preview(
        userId,
        periodId,
      );

    assert.equal(preview.assignedCriteria, 2);
    assert.equal(
      preview.calculation?.totalScore,
      null,
    );

    pass("Updated assignments reflected in preview");

    // Temporary database state used only to test
    // management service restrictions.
    await prisma.kpiPeriod.update({
      where: { id: periodId },
      data: { status: "CLOSED" },
    });

    await assert.rejects(
      () => kpiPeriodService.rename(
        period.id,
        "Forbidden rename",
      ),
      /not editable/,
    );

    pass("Closed period rename rejected");

    await assert.rejects(
      () => kpiAssignmentService.replaceAssignments(
        userId,
        period.id,
        [],
      ),
      /not editable/,
    );

    pass("Closed period assignment changes rejected");

    await prisma.kpiPeriod.update({
      where: { id: periodId },
      data: {
        status: "LOCKED",
        lockedAt: new Date(),
      },
    });

    await assert.rejects(
      () => kpiPeriodService.rename(
        period.id,
        "Forbidden rename",
      ),
      /not editable/,
    );

    pass("Locked period rename rejected");

    await assert.rejects(
      () => kpiAssignmentService.replaceAssignments(
        userId,
        period.id,
        [],
      ),
      /not editable/,
    );

    pass("Locked period assignment changes rejected");

    const locked =
      await kpiEvaluationService.preview(
        userId,
        periodId,
      );

    assert.equal(
      locked.source,
      "SAVED_EVALUATION",
    );

    assert.equal(locked.canFinalize, false);

    assert.ok(
      locked.reviewReasons.includes(
        "LOCKED_PERIOD_WITHOUT_EVALUATION",
      ),
    );

    pass("Locked period is not recalculated");

    console.log(
      `\n${passed} KPI management checks passed.`,
    );

  } finally {
    if (periodId !== undefined) {
      const temporaryPeriod =
        await prisma.kpiPeriod.findUnique({
          where: { id: periodId },
        });

      if (
        temporaryPeriod &&
        [
          name,
          `${name} RENAMED`,
        ].includes(temporaryPeriod.name)
      ) {
        await prisma.$transaction([
          prisma.kpiAssignment.deleteMany({
            where: { periodId },
          }),

          prisma.kpiPeriod.delete({
            where: { id: periodId },
          }),
        ]);

        console.log(
          "Temporary test records cleaned up.",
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