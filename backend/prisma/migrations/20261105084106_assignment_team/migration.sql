-- AlterTable
ALTER TABLE "VehicleAssignment" ADD COLUMN     "teamId" INTEGER;

-- CreateIndex
CREATE INDEX "VehicleAssignment_teamId_idx" ON "VehicleAssignment"("teamId");

-- AddForeignKey
ALTER TABLE "VehicleAssignment" ADD CONSTRAINT "VehicleAssignment_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;
