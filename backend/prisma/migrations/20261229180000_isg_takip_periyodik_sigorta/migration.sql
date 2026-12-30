-- İSG Takip: periyodik kontrol bakım tipinden ayrılır, sigorta poliçeleri eklenir.
-- "Periyodik kontrol" tipindeki eski bakım kayıtları yeni tabloya taşınır
-- (sonuçları kayıtta olmadığı için "Uygun" kabul edilir), sonra bakım tipinden çıkarılır.

-- CreateEnum
CREATE TYPE "IsgPeriodicControlResult" AS ENUM ('PASSED', 'FAILED');

-- AlterTable
ALTER TABLE "IsgMachine" ADD COLUMN "requiresPeriodicControl" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "IsgPeriodicControl" (
    "id" SERIAL NOT NULL,
    "machineId" INTEGER NOT NULL,
    "controlDate" DATE NOT NULL,
    "result" "IsgPeriodicControlResult" NOT NULL DEFAULT 'PASSED',
    "nextDate" DATE,
    "performedBy" TEXT,
    "reportNo" TEXT,
    "note" TEXT,
    "fileName" TEXT,
    "storedName" TEXT,
    "mimeType" TEXT,
    "size" INTEGER,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "IsgPeriodicControl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IsgInsurancePolicy" (
    "id" SERIAL NOT NULL,
    "machineId" INTEGER NOT NULL,
    "insurer" TEXT NOT NULL,
    "policyNo" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "note" TEXT,
    "fileName" TEXT,
    "storedName" TEXT,
    "mimeType" TEXT,
    "size" INTEGER,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "IsgInsurancePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IsgPeriodicControl_storedName_key" ON "IsgPeriodicControl"("storedName");

-- CreateIndex
CREATE INDEX "IsgPeriodicControl_machineId_deletedAt_idx" ON "IsgPeriodicControl"("machineId", "deletedAt");

-- CreateIndex
CREATE INDEX "IsgPeriodicControl_nextDate_idx" ON "IsgPeriodicControl"("nextDate");

-- CreateIndex
CREATE UNIQUE INDEX "IsgInsurancePolicy_storedName_key" ON "IsgInsurancePolicy"("storedName");

-- CreateIndex
CREATE INDEX "IsgInsurancePolicy_machineId_deletedAt_idx" ON "IsgInsurancePolicy"("machineId", "deletedAt");

-- CreateIndex
CREATE INDEX "IsgInsurancePolicy_endDate_idx" ON "IsgInsurancePolicy"("endDate");

-- AddForeignKey
ALTER TABLE "IsgPeriodicControl" ADD CONSTRAINT "IsgPeriodicControl_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "IsgMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgInsurancePolicy" ADD CONSTRAINT "IsgInsurancePolicy_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "IsgMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Veri taşıma: "Periyodik kontrol" tipindeki bakım kayıtları (kaldırılmışlar dahil,
-- yükleyen / tarih / dosya bilgileriyle) periyodik kontrol kaydı olur.
-- Dosyalar aynı klasörde durduğu için yalnızca kayıt taşınır.
INSERT INTO "IsgPeriodicControl" (
    "machineId", "controlDate", "result", "nextDate", "performedBy", "note",
    "fileName", "storedName", "mimeType", "size",
    "createdById", "updatedById", "createdAt", "updatedAt", "deletedAt", "deletedById"
)
SELECT
    "machineId", "maintenanceDate", 'PASSED', "nextDate", "performedBy", "note",
    "fileName", "storedName", "mimeType", "size",
    "createdById", "updatedById", "createdAt", "updatedAt", "deletedAt", "deletedById"
FROM "IsgMaintenance"
WHERE "type" = 'PERIODIC_CHECK'
ORDER BY "id";

-- Periyodik kontrol kaydı olan makineler "Periyodik kontrol gerektirir" olarak işaretlenir
UPDATE "IsgMachine" m
SET "requiresPeriodicControl" = true
WHERE EXISTS (
    SELECT 1 FROM "IsgPeriodicControl" p
    WHERE p."machineId" = m."id" AND p."deletedAt" IS NULL
);

DELETE FROM "IsgMaintenance" WHERE "type" = 'PERIODIC_CHECK';

-- AlterEnum: PERIODIC_CHECK bakım tiplerinden çıkar
CREATE TYPE "IsgMaintenanceType_new" AS ENUM ('MONTHLY', 'ANNUAL', 'BREAKDOWN');
ALTER TABLE "IsgMaintenance" ALTER COLUMN "type" TYPE "IsgMaintenanceType_new" USING ("type"::text::"IsgMaintenanceType_new");
ALTER TYPE "IsgMaintenanceType" RENAME TO "IsgMaintenanceType_old";
ALTER TYPE "IsgMaintenanceType_new" RENAME TO "IsgMaintenanceType";
DROP TYPE "IsgMaintenanceType_old";
