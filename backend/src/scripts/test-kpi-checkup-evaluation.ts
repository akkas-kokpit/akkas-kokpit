import assert from "node:assert/strict";
import { prisma } from "../config/env.js";

import {
  kpiCheckupEvaluationService,
} from "../services/kpi-checkup-evaluation.service.js";

async function main() {
  const database = new URL(
    process.env.DATABASE_URL ?? "",
  );

  if (
    !["localhost", "127.0.0.1"].includes(
      database.hostname,
    ) ||
    database.pathname !== "/akkas_kokpit_test"
  ) {
    throw new Error("Only local test database is allowed.");
  }

  const cases = [
    {
      userId: 89,
      startDate: "2026-11-01",
      endDate: "2026-11-30",
    },
    {
      userId: 57,
      startDate: "2026-10-01",
      endDate: "2026-10-31",
    },
  ];

  for (const item of cases) {
    const result =
      await kpiCheckupEvaluationService.evaluate(
        item.userId,
        item.startDate,
        item.endDate,
      );

    assert.equal(result.observedCreatedForms, 1);
    assert.equal(result.observedPreparedReports, 0);
    assert.equal(result.observedApprovals, 0);

    assert.equal(
      result.metrics.CHECKUP_CREATED_COUNT, null,
    );

    assert.equal(
      result.metrics.CHECKUP_REPORT_COUNT, null,
    );

    assert.equal(result.canFinalize, false);

    console.log(result);
    console.log(`PASS: Employee ${item.userId}`);
  }

  console.log("\nCheckup evaluation test passed.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });