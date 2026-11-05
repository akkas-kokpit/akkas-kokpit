-- CreateTable
CREATE TABLE "VehicleAssignmentPassenger" (
    "assignmentId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VehicleAssignmentPassenger_pkey" PRIMARY KEY ("assignmentId","userId")
);

-- CreateIndex
CREATE INDEX "VehicleAssignmentPassenger_userId_idx" ON "VehicleAssignmentPassenger"("userId");

-- AddForeignKey
ALTER TABLE "VehicleAssignmentPassenger" ADD CONSTRAINT "VehicleAssignmentPassenger_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "VehicleAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleAssignmentPassenger" ADD CONSTRAINT "VehicleAssignmentPassenger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
