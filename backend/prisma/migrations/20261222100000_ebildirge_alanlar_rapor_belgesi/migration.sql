-- E-Bildirge: kişiye özel belge türü / kanun, meslek kodu, belge durumu.
-- Personel Rapor Sorgulama: rapor belgesi (PDF / fotoğraf).

-- AlterEnum
ALTER TYPE "SensitiveField" ADD VALUE 'SICK_REPORT_FILE';

-- AlterTable
ALTER TABLE "PayrollPersonnelCard" ADD COLUMN "sgkBelgeTuru" TEXT,
ADD COLUMN "sgkKanunNo" TEXT,
ADD COLUMN "professionCode" TEXT;

-- AlterTable
ALTER TABLE "PayrollSgkDocument" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'SAVED',
ADD COLUMN "submittedAt" DATE,
ADD COLUMN "accrualDate" DATE,
ADD COLUMN "statusNote" TEXT,
ADD COLUMN "statusById" INTEGER,
ADD COLUMN "statusAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PayrollSickReportFile" (
    "id" SERIAL NOT NULL,
    "reportId" INTEGER NOT NULL,
    "fileName" TEXT NOT NULL,
    "storedName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploadedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollSickReportFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayrollSickReportFile_storedName_key" ON "PayrollSickReportFile"("storedName");

-- CreateIndex
CREATE INDEX "PayrollSickReportFile_reportId_idx" ON "PayrollSickReportFile"("reportId");

-- AddForeignKey
ALTER TABLE "PayrollSgkDocument" ADD CONSTRAINT "PayrollSgkDocument_statusById_fkey" FOREIGN KEY ("statusById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollSickReportFile" ADD CONSTRAINT "PayrollSickReportFile_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "PayrollSickReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollSickReportFile" ADD CONSTRAINT "PayrollSickReportFile_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
