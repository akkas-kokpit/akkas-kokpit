import assert from "node:assert/strict";
import { prisma } from "../config/env.js";

import {
  kpiOfferEvaluationService,
} from "../services/kpi-offer-evaluation.service.js";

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
    throw new Error("Only local test database is allowed.");
  }

  assert.equal(await prisma.offer.count(), 0);
  assert.equal(await prisma.offerEvent.count(), 0);
  assert.equal(await prisma.offerContract.count(), 0);

  const user = await prisma.user.findFirst({
    where: { isActive: true },
    select: { id: true },
    orderBy: { id: "asc" },
  });

  assert.ok(user, "Active test employee not found.");

  const result =
    await kpiOfferEvaluationService.evaluate(
      user.id,
      "2026-11-01",
      "2026-11-30",
    );

  assert.equal(result.observedCreatedOffers, 0);
  console.log("PASS: Empty offer data");

  assert.equal(result.observedFirstSendRecords, 0);
  console.log("PASS: Empty sending history");

  assert.equal(result.observedContractCreations, 0);
  console.log("PASS: Empty contract history");

  for (const value of Object.values(result.metrics)) {
    assert.equal(value, null);
  }

  console.log("PASS: Unverified obligations excluded");

  assert.equal(result.canFinalize, false);
  console.log("PASS: Final evaluation protection");

  await assert.rejects(
    () => kpiOfferEvaluationService.evaluate(
      user.id,
      "2026-11-30",
      "2026-11-01",
    ),
  );

  console.log("PASS: Invalid date range rejected");

  console.log(result);
  console.log("\nOffer evaluation test passed.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });