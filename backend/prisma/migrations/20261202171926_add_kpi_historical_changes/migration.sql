-- CreateEnum
CREATE TYPE "KpiHistoricalEntity" AS ENUM ('PERSONNEL_SNAPSHOT', 'OBLIGATION', 'WORK_DAY');

-- CreateEnum
CREATE TYPE "KpiHistoricalAction" AS ENUM ('CORRECTION', 'VERIFICATION_REVOKED');

-- CreateTable
CREATE TABLE "KpiHistoricalChange" (
    "id" SERIAL NOT NULL,
    "snapshotId" INTEGER NOT NULL,
    "actorId" INTEGER NOT NULL,
    "entityType" "KpiHistoricalEntity" NOT NULL,
    "entityId" INTEGER NOT NULL,
    "action" "KpiHistoricalAction" NOT NULL,
    "beforeData" JSONB NOT NULL,
    "afterData" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KpiHistoricalChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KpiHistoricalChange_snapshotId_createdAt_idx" ON "KpiHistoricalChange"("snapshotId", "createdAt");

-- CreateIndex
CREATE INDEX "KpiHistoricalChange_entityType_entityId_idx" ON "KpiHistoricalChange"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "KpiHistoricalChange_actorId_createdAt_idx" ON "KpiHistoricalChange"("actorId", "createdAt");

-- AddForeignKey
ALTER TABLE "KpiHistoricalChange" ADD CONSTRAINT "KpiHistoricalChange_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "KpiPersonnelSnapshot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KpiHistoricalChange" ADD CONSTRAINT "KpiHistoricalChange_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

