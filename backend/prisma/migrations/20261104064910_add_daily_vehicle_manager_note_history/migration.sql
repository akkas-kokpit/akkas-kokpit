-- CreateEnum
CREATE TYPE "ManagerNoteAction" AS ENUM ('CREATED', 'UPDATED', 'CLEARED');

-- CreateTable
CREATE TABLE "DailyVehicleManagerNoteHistory" (
    "id" SERIAL NOT NULL,
    "assignmentId" INTEGER NOT NULL,
    "reportDate" DATE NOT NULL,
    "action" "ManagerNoteAction" NOT NULL,
    "oldNote" TEXT,
    "newNote" TEXT NOT NULL,
    "actorId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyVehicleManagerNoteHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DailyVehicleManagerNoteHistory_assignmentId_reportDate_idx" ON "DailyVehicleManagerNoteHistory"("assignmentId", "reportDate");

-- CreateIndex
CREATE INDEX "DailyVehicleManagerNoteHistory_actorId_createdAt_idx" ON "DailyVehicleManagerNoteHistory"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "DailyVehicleManagerNoteHistory" ADD CONSTRAINT "DailyVehicleManagerNoteHistory_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "VehicleAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyVehicleManagerNoteHistory" ADD CONSTRAINT "DailyVehicleManagerNoteHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
