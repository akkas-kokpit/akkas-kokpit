import assert from "node:assert/strict";

import { prisma } from "../config/env.js";

import {
  kpiEvaluationService,
} from "../services/kpi-evaluation.service.js";

import {
  KPI_DEFINITIONS,
} from "../constants/kpi-definitions.js";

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

  const period = await prisma.kpiPeriod.findFirst({
    where: {
      name: "KPI LOCAL TEST 2026-11",
      status: "OPEN",
    },
  });

  assert.ok(period, "Local test period not found.");

  const beforeCount =
    await prisma.kpiEvaluation.count();

  const result = await kpiEvaluationService.preview(
    75,
    period.id,
  );

  assert.equal(result.source, "LIVE_PREVIEW");
  assert.equal(result.preview, true);

  console.log("PASS: Live preview generated");

  if (
    !result.criteria ||
    !result.calculation ||
    !result.modules ||
    !result.observedMetrics
  ) {
    throw new Error("Incomplete KPI preview.");
  }

  assert.equal(result.user.id, 75);
  assert.equal(result.period.id, period.id);

  console.log("PASS: Correct employee and period");

  assert.equal(result.criteria.length, 15);
  assert.equal(result.totalCriteria, 15);

  console.log("PASS: All 15 KPI criteria returned");

  assert.equal(
    Object.keys(result.modules).length,
    5,
  );

  console.log("PASS: All five modules integrated");

  for (const definition of KPI_DEFINITIONS) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(
        result.observedMetrics,
        definition.code,
      ),
      `Missing metric: ${definition.code}`,
    );
  }

  assert.equal(
    Object.keys(result.observedMetrics).length,
    15,
  );

  console.log("PASS: All metric codes resolved");

  const assigned = result.criteria.filter(
    (criterion) => criterion.assigned,
  );

  const unassigned = result.criteria.filter(
    (criterion) => !criterion.assigned,
  );

  assert.equal(assigned.length, 3);
  assert.equal(result.assignedCriteria, 3);

  console.log("PASS: Three assigned criteria");

  assert.equal(unassigned.length, 12);

  for (const criterion of unassigned) {
    assert.equal(criterion.isApplicable, false);
    assert.equal(criterion.score, null);
    assert.equal(
      criterion.exclusionReason,
      "NO_ACTIVE_ASSIGNMENT",
    );
  }

  console.log("PASS: Unassigned criteria excluded");

  const expectedTargets = [
    {
      code: "ATTENDANCE_COMPLETION_RATE",
      target: 100,
      weight: 40,
    },
    {
      code: "DAILY_REPORT_SUBMISSION_RATE",
      target: 100,
      weight: 30,
    },
    {
      code: "SALES_VISIT_TOTAL_COUNT",
      target: 20,
      weight: 30,
    },
  ];

  for (const expected of expectedTargets) {
    const criterion = assigned.find(
      (item) => item.code === expected.code,
    );

    assert.ok(criterion);

    assert.equal(
      criterion.targetValue,
      expected.target,
    );

    assert.equal(
      criterion.weight,
      expected.weight,
    );
  }

  console.log("PASS: Targets and weights preserved");

  for (const criterion of assigned) {
    assert.equal(criterion.actualValue, null);
    assert.equal(criterion.score, null);
    assert.equal(criterion.isApplicable, false);

    assert.equal(
      criterion.exclusionReason,
      "HISTORICAL_OBLIGATION_NOT_VERIFIED",
    );
  }

  console.log("PASS: Unverified obligations excluded");

  assert.equal(
    result.calculation.totalScore,
    null,
  );

  console.log("PASS: Missing data is not zero score");

  assert.equal(
    result.calculation.totalWeight,
    0,
  );

  assert.equal(
    result.calculation.applicableCount,
    0,
  );

  assert.equal(
    result.calculation.excludedCount,
    3,
  );

  console.log("PASS: Excluded weights not calculated");

  assert.equal(result.canFinalize, false);

  console.log("PASS: Finalization protection");

  const unassignedUser =
    await prisma.user.findFirst({
      where: {
        id: { not: 75 },
        isActive: true,
        kpiAssignments: {
          none: {
            periodId: period.id,
            isActive: true,
          },
        },
      },
      select: { id: true },
    });

  assert.ok(unassignedUser);

  const emptyResult =
    await kpiEvaluationService.preview(
      unassignedUser.id,
      period.id,
    );

  assert.equal(
    emptyResult.assignedCriteria,
    0,
  );

  assert.equal(
    emptyResult.calculation?.totalScore,
    null,
  );

  console.log("PASS: Employee without assignments");

  await assert.rejects(
    () => kpiEvaluationService.preview(
      0,
      period.id,
    ),
    /Invalid employee ID/,
  );

  console.log("PASS: Invalid employee ID rejected");

  await assert.rejects(
    () => kpiEvaluationService.preview(
      75,
      0,
    ),
    /Invalid KPI period ID/,
  );

  console.log("PASS: Invalid period ID rejected");

  const afterCount =
    await prisma.kpiEvaluation.count();

  assert.equal(beforeCount, afterCount);

  console.log("PASS: Preview does not save evaluations");

  console.table(
    result.criteria.map((criterion) => ({
      code: criterion.code,
      assigned: criterion.assigned,
      target: criterion.targetValue,
      weight: criterion.weight,
      observed: criterion.observedMetric,
      actual: criterion.actualValue,
      score: criterion.score,
    })),
  );

  console.log({
    userId: result.user.id,
    periodId: result.period.id,
    totalCriteria: result.totalCriteria,
    assignedCriteria: result.assignedCriteria,
    totalScore: result.calculation.totalScore,
    canFinalize: result.canFinalize,
  });

  console.log(
    "\n16 common KPI evaluation checks passed.",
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