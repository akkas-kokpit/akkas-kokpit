-- CreateTable
CREATE TABLE "DailyVehicleManagerNote" (
    "id" SERIAL NOT NULL,
    "assignmentId" INTEGER NOT NULL,
    "reportDate" DATE NOT NULL,
    "note" TEXT NOT NULL,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyVehicleManagerNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DailyVehicleManagerNote_reportDate_idx" ON "DailyVehicleManagerNote"("reportDate");

-- CreateIndex
CREATE UNIQUE INDEX "DailyVehicleManagerNote_assignmentId_reportDate_key" ON "DailyVehicleManagerNote"("assignmentId", "reportDate");

-- AddForeignKey
ALTER TABLE "DailyVehicleManagerNote" ADD CONSTRAINT "DailyVehicleManagerNote_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "VehicleAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyVehicleManagerNote" ADD CONSTRAINT "DailyVehicleManagerNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyVehicleManagerNote" ADD CONSTRAINT "DailyVehicleManagerNote_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
