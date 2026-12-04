import assert from "node:assert/strict";
import { prisma } from "../config/env.js";

import {
  kpiSalesVisitEvaluationService,
} from "../services/kpi-sales-visit-evaluation.service.js";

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
      userId: 75,
      total: 5,
      submitted: 4,
      reports: 2,
      unknown: 4,
    },
    {
      userId: 58,
      total: 3,
      submitted: 2,
      reports: 2,
      unknown: 2,
    },
  ];

  for (const item of cases) {
    const result =
      await kpiSalesVisitEvaluationService.evaluate(
        item.userId,
        "2026-10-01",
        "2026-11-30",
      );

    assert.equal(
      result.observedTotalVisits,
      item.total,
    );

    assert.equal(
      result.observedSubmittedVisits,
      item.submitted,
    );

    assert.equal(
      result.observedUnsubmittedVisits,
      item.total - item.submitted,
    );

    assert.equal(
      result.observedSubmittedReports,
      item.reports,
    );

    assert.equal(
      result.unknownMeetingType,
      item.unknown,
    );

    assert.equal(
      result.invalidSubmissionDays,
      0,
    );

    for (const value of Object.values(result.metrics)) {
      assert.equal(value, null);
    }

    assert.equal(result.canFinalize, false);

    console.log(result);
    console.log(`PASS: Employee ${item.userId}`);
  }

  console.log("\nSales visit evaluation test passed.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });