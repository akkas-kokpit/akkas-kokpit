import assert from "node:assert/strict";
import { prisma } from "../config/env.js";

import {
  kpiRepository,
} from "../repositories/kpi.repository.js";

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

  await kpiRepository.syncDefinitions();

  const definitions =
    await kpiRepository.listDefinitions();

  assert.equal(definitions.length, 15);

  console.log("PASS: 15 KPI definitions synchronized");

  const user = await prisma.user.findUnique({
    where: { id: 75 },
    select: {
      id: true,
      isActive: true,
    },
  });

  assert.ok(user, "Test employee not found.");

  const startDate = new Date(
    "2026-11-01T00:00:00Z",
  );

  const endDate = new Date(
    "2026-11-30T00:00:00Z",
  );

  const period = await prisma.$transaction(
    async (tx) => {
      const existing =
        await tx.kpiPeriod.findUnique({
          where: {
            startDate_endDate: {
              startDate,
              endDate,
            },
          },
        });

      if (
        existing &&
        (
          existing.name !== "KPI LOCAL TEST 2026-11" ||
          existing.status !== "OPEN"
        )
      ) {
        throw new Error(
          "Existing period is not a local test period.",
        );
      }

      const period = existing ??
        await tx.kpiPeriod.create({
          data: {
            name: "KPI LOCAL TEST 2026-11",
            startDate,
            endDate,
            status: "OPEN",
          },
        });

      const targets = [
        {
          code: "ATTENDANCE_COMPLETION_RATE",
          targetValue: 100,
          weight: 40,
        },
        {
          code: "DAILY_REPORT_SUBMISSION_RATE",
          targetValue: 100,
          weight: 30,
        },
        {
          code: "SALES_VISIT_TOTAL_COUNT",
          targetValue: 20,
          weight: 30,
        },
      ];

      for (const target of targets) {
        const definition = definitions.find(
          (item) => item.code === target.code,
        );

        assert.ok(definition);

        await tx.kpiAssignment.upsert({
          where: {
            userId_definitionId_periodId: {
              userId: user.id,
              definitionId: definition.id,
              periodId: period.id,
            },
          },

          create: {
            userId: user.id,
            definitionId: definition.id,
            periodId: period.id,
            targetValue: target.targetValue,
            weight: target.weight,
            isActive: true,
          },

          update: {},
        });
      }

      return period;
    },
  );

  const assignments =
    await kpiRepository.listAssignments(
      user.id,
      period.id,
    );

  assert.equal(assignments.length, 3);

  const totalWeight = assignments.reduce(
    (sum, assignment) =>
      sum + Number(assignment.weight),
    0,
  );

  assert.equal(totalWeight, 100);

  console.log("PASS: Local test period created");
  console.log("PASS: Three test assignments created");
  console.log("PASS: Assignment weights total 100");

  console.log({
    userId: user.id,
    periodId: period.id,
    periodName: period.name,
    definitionCount: definitions.length,
    assignmentCount: assignments.length,
    totalWeight,
  });

  console.log("\nKPI local test setup completed.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });