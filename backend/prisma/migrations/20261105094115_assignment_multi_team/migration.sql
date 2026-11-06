/*
  Warnings:

  - You are about to drop the column `teamId` on the `VehicleAssignment` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "VehicleAssignment" DROP CONSTRAINT "VehicleAssignment_teamId_fkey";

-- DropIndex
DROP INDEX "VehicleAssignment_teamId_idx";

-- AlterTable
ALTER TABLE "VehicleAssignment" DROP COLUMN "teamId";

-- CreateTable
CREATE TABLE "VehicleAssignmentTeam" (
    "assignmentId" INTEGER NOT NULL,
    "teamId" INTEGER NOT NULL,

    CONSTRAINT "VehicleAssignmentTeam_pkey" PRIMARY KEY ("assignmentId","teamId")
);

-- CreateIndex
CREATE INDEX "VehicleAssignmentTeam_teamId_idx" ON "VehicleAssignmentTeam"("teamId");

-- AddForeignKey
ALTER TABLE "VehicleAssignmentTeam" ADD CONSTRAINT "VehicleAssignmentTeam_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "VehicleAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleAssignmentTeam" ADD CONSTRAINT "VehicleAssignmentTeam_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
