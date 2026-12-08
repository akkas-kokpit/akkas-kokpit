import assert from "node:assert/strict";
import { prisma } from "../config/env.js";
import {
  kpiAttendanceDataRepository,
} from "../repositories/kpi-attendance-data.repository.js";

async function main() {
  const database = new URL(process.env.DATABASE_URL ?? "");

  if (
    database.hostname !== "localhost" &&
    database.hostname !== "127.0.0.1"
  ) {
    throw new Error("Only local database is allowed.");
  }

  if (
    database.pathname !== "/akkas_kokpit_test" &&
    database.pathname !== "/akkas_kokpit_kpi"
  ) {
    throw new Error("Only KPI or test database is allowed.");
  }

  const employee = await prisma.user.findFirst({
    where: {
      isActive: true,
    },
    select: {
      id: true,
    },
    orderBy: { id: "asc" },
  });

  if (!employee) {
    throw new Error("No active employee found.");
  }

  const data =
    await kpiAttendanceDataRepository.getEmployeeData(
      employee.id,
      "2026-11-01",
      "2026-11-30",
    );

  assert.equal(data.user.id, employee.id);

  assert.equal(data.startDate, "2026-11-01");
  assert.equal(data.endDate, "2026-11-30");

  assert.ok(Array.isArray(data.leaves));
  assert.ok(Array.isArray(data.sessions));

  console.log("PASS: Employee data retrieved");
  console.log("PASS: Attendance date range");
  console.log("PASS: Leave records retrieved");
  console.log("PASS: Work sessions retrieved");

  console.log({
    userId: data.user.id,
    profileFound: data.profile !== null,
    scheduleFound: data.schedule !== null,
    dailyTargetMinutes:
      data.schedule?.dailyTargetMinutes ?? null,
    employmentStatus:
      data.profile?.employmentStatus ?? null,
    workType: data.profile?.workType ?? null,
    approvedLeaveCount: data.leaves.length,
    workSessionCount: data.sessions.length,
    completedSessions: data.sessions.filter(
      (session) => session.status === "COMPLETED",
    ).length,
    activeSessions: data.sessions.filter(
      (session) => session.status === "ACTIVE",
    ).length,
    approvedOvertimeSessions: data.sessions.filter(
      (session) =>
        session.overtimeRequest?.status === "APPROVED",
    ).length,
  });

  await assert.rejects(() =>
    kpiAttendanceDataRepository.getEmployeeData(
      employee.id,
      "2026-12-01",
      "2026-11-01",
    ),
  );

  console.log("PASS: Invalid date range rejected");
  console.log("\nKPI attendance data smoke test passed.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });