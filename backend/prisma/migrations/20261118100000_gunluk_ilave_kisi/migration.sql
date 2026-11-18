-- Sabit araçta sadece o güne ait ilave kişiler
CREATE TABLE "AssignmentDayPassenger" (
    "assignmentId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssignmentDayPassenger_pkey" PRIMARY KEY ("assignmentId","date","userId")
);

CREATE INDEX "AssignmentDayPassenger_userId_date_idx" ON "AssignmentDayPassenger"("userId", "date");

CREATE INDEX "AssignmentDayPassenger_date_idx" ON "AssignmentDayPassenger"("date");

ALTER TABLE "AssignmentDayPassenger" ADD CONSTRAINT "AssignmentDayPassenger_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "VehicleAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssignmentDayPassenger" ADD CONSTRAINT "AssignmentDayPassenger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssignmentDayPassenger" ADD CONSTRAINT "AssignmentDayPassenger_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;