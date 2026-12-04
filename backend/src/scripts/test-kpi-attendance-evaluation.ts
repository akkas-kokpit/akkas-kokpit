import assert from "node:assert/strict";
import { prisma } from "../config/env.js";
import {
  kpiAttendanceEvaluationService,
} from "../services/kpi-attendance-evaluation.service.js";

async function main() {
  const database = new URL(process.env.DATABASE_URL ?? "");

  if (
    !["localhost", "127.0.0.1"].includes(database.hostname) ||
    ![
      "/akkas_kokpit_test",
      "/akkas_kokpit_kpi",
    ].includes(database.pathname)
  ) {
    throw new Error("Only local test database is allowed.");
  }

  for (const userId of [55, 75]) {
    const result =
      await kpiAttendanceEvaluationService.evaluate(
        userId,
        "2026-11-01",
        "2026-11-30",
      );

    assert.equal(result.days.length, 30);
    assert.equal(result.canFinalize, false);

    assert.ok(
      result.observedNormalMinutes +
      result.observedOvertimeMinutes > 0,
      "Expected real completed work records.",
    );

    console.log({
      userId,
      expectedDays: result.expectedDays,
      attendedDays: result.attendedDays,
      excludedDays: result.excludedDays,
      expectedMinutes: result.expectedMinutes,
      observedNormalMinutes: result.observedNormalMinutes,
      observedOvertimeMinutes: result.observedOvertimeMinutes,
      completionRate: result.completionRate,
      participationRate: result.participationRate,
      missingMinutes: result.missingMinutes,
      reviewDays: result.reviewDates.length,
      reviewReasons: [
        ...new Set(
          result.reviewDates.map((day) => day.reason),
        ),
      ],
      canFinalize: result.canFinalize,
    });

    console.log(`PASS: Employee ${userId}`);
  }

  console.log("Attendance evaluation test passed.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });