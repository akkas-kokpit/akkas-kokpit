-- İSG Takip modülü: eğitimler, makineler, bakım ve kalibrasyon kayıtları

-- AlterEnum
ALTER TYPE "AuditModule" ADD VALUE 'ISG_TRACKING';

-- CreateEnum
CREATE TYPE "IsgMaintenanceType" AS ENUM ('MONTHLY', 'ANNUAL', 'PERIODIC_CHECK', 'BREAKDOWN');

-- CreateEnum
CREATE TYPE "IsgCalibrationResult" AS ENUM ('PASSED', 'FAILED');

-- CreateTable
CREATE TABLE "IsgTrainingType" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "validityMonths" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IsgTrainingType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IsgTrainingRecord" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "trainingTypeId" INTEGER NOT NULL,
    "trainingDate" DATE NOT NULL,
    "validUntil" DATE,
    "provider" TEXT,
    "note" TEXT,
    "certificateFileName" TEXT,
    "certificateStoredName" TEXT,
    "certificateMimeType" TEXT,
    "certificateSize" INTEGER,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" INTEGER,

    CONSTRAINT "IsgTrainingRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IsgMachine" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "modelName" TEXT,
    "serialNumber" TEXT,
    "location" TEXT,
    "supplier" TEXT,
    "purchaseDate" DATE,
    "warrantyMonths" INTEGER,
    "warrantyEndDate" DATE,
    "requiresCalibration" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "contractFileName" TEXT,
    "contractStoredName" TEXT,
    "contractMimeType" TEXT,
    "contractSize" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER NOT NULL,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IsgMachine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IsgMaintenance" (
    "id" SERIAL NOT NULL,
    "machineId" INTEGER NOT NULL,
    "type" "IsgMaintenanceType" NOT NULL,
    "maintenanceDate" DATE NOT NULL,
    "nextDate" DATE,
    "performedBy" TEXT,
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

    CONSTRAINT "IsgMaintenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IsgCalibration" (
    "id" SERIAL NOT NULL,
    "machineId" INTEGER NOT NULL,
    "calibrationDate" DATE NOT NULL,
    "result" "IsgCalibrationResult" NOT NULL DEFAULT 'PASSED',
    "nextDate" DATE,
    "performedBy" TEXT,
    "certificateNo" TEXT,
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

    CONSTRAINT "IsgCalibration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IsgTrainingType_name_key" ON "IsgTrainingType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "IsgTrainingRecord_certificateStoredName_key" ON "IsgTrainingRecord"("certificateStoredName");

-- CreateIndex
CREATE INDEX "IsgTrainingRecord_userId_deletedAt_idx" ON "IsgTrainingRecord"("userId", "deletedAt");

-- CreateIndex
CREATE INDEX "IsgTrainingRecord_trainingTypeId_idx" ON "IsgTrainingRecord"("trainingTypeId");

-- CreateIndex
CREATE INDEX "IsgTrainingRecord_validUntil_idx" ON "IsgTrainingRecord"("validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "IsgMachine_contractStoredName_key" ON "IsgMachine"("contractStoredName");

-- CreateIndex
CREATE INDEX "IsgMachine_isActive_idx" ON "IsgMachine"("isActive");

-- CreateIndex
CREATE INDEX "IsgMachine_warrantyEndDate_idx" ON "IsgMachine"("warrantyEndDate");

-- CreateIndex
CREATE UNIQUE INDEX "IsgMaintenance_storedName_key" ON "IsgMaintenance"("storedName");

-- CreateIndex
CREATE INDEX "IsgMaintenance_machineId_deletedAt_idx" ON "IsgMaintenance"("machineId", "deletedAt");

-- CreateIndex
CREATE INDEX "IsgMaintenance_nextDate_idx" ON "IsgMaintenance"("nextDate");

-- CreateIndex
CREATE UNIQUE INDEX "IsgCalibration_storedName_key" ON "IsgCalibration"("storedName");

-- CreateIndex
CREATE INDEX "IsgCalibration_machineId_deletedAt_idx" ON "IsgCalibration"("machineId", "deletedAt");

-- CreateIndex
CREATE INDEX "IsgCalibration_nextDate_idx" ON "IsgCalibration"("nextDate");

-- AddForeignKey
ALTER TABLE "IsgTrainingRecord" ADD CONSTRAINT "IsgTrainingRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgTrainingRecord" ADD CONSTRAINT "IsgTrainingRecord_trainingTypeId_fkey" FOREIGN KEY ("trainingTypeId") REFERENCES "IsgTrainingType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgMaintenance" ADD CONSTRAINT "IsgMaintenance_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "IsgMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IsgCalibration" ADD CONSTRAINT "IsgCalibration_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "IsgMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Modül kaydı: kişilere atanınca sayfa menüde görünür (Admin her zaman görür)
INSERT INTO "Module" ("code", "name", "isActive")
VALUES ('ISG_TAKIP', 'İSG Takip', true)
ON CONFLICT ("code") DO NOTHING;

-- Admin rolü (isSystem) iki izni de alır; diğer rollere Yetkilendirme ekranından verilir.
-- (Admin izinleri de kutulardan okunduğu için yeni izinler migration ile eklenir.)
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT r."id", p."permission"
FROM "Role" r
CROSS JOIN (VALUES ('isg-tracking:view'), ('isg-tracking:manage')) AS p("permission")
WHERE r."isSystem" = true
ON CONFLICT DO NOTHING;

-- Başlangıç eğitim türleri. Süreler ekrandan değiştirilebilir;
-- boş süre = süresiz (bitiş tarihi önerilmez).
INSERT INTO "IsgTrainingType" ("name", "validityMonths", "sortOrder", "updatedAt") VALUES
  ('Temel İSG Eğitimi', 12, 1, NOW()),
  ('İlk Yardım Eğitimi', 36, 2, NOW()),
  ('Yangın ve Acil Durum Eğitimi', 12, 3, NOW()),
  ('Yüksekte Çalışma Eğitimi', 12, 4, NOW()),
  ('Kapalı Alanda Çalışma Eğitimi', 12, 5, NOW()),
  ('Forklift Operatörlüğü', NULL, 6, NOW()),
  ('İş Ekipmanları Kullanım Eğitimi', NULL, 7, NOW()),
  ('Kişisel Koruyucu Donanım Eğitimi', NULL, 8, NOW())
ON CONFLICT ("name") DO NOTHING;
