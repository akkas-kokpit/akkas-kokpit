-- CreateEnum
CREATE TYPE "CheckupReportFileKind" AS ENUM ('GENERATED', 'UPLOADED');

-- CreateTable
CREATE TABLE "CheckupReportFile" (
    "id" SERIAL NOT NULL,
    "checkupId" INTEGER NOT NULL,
    "kind" "CheckupReportFileKind" NOT NULL,
    "fileName" TEXT NOT NULL,
    "storedName" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckupReportFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckupReportApproval" (
    "id" SERIAL NOT NULL,
    "checkupId" INTEGER NOT NULL,
    "sourceFileId" INTEGER NOT NULL,
    "pdfFileName" TEXT NOT NULL,
    "pdfStoredName" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "approvedById" INTEGER NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckupReportApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CheckupReportFile_storedName_key" ON "CheckupReportFile"("storedName");

-- CreateIndex
CREATE INDEX "CheckupReportFile_checkupId_createdAt_idx" ON "CheckupReportFile"("checkupId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CheckupReportApproval_pdfStoredName_key" ON "CheckupReportApproval"("pdfStoredName");

-- CreateIndex
CREATE INDEX "CheckupReportApproval_checkupId_approvedAt_idx" ON "CheckupReportApproval"("checkupId", "approvedAt");

-- AddForeignKey
ALTER TABLE "CheckupReportFile" ADD CONSTRAINT "CheckupReportFile_checkupId_fkey" FOREIGN KEY ("checkupId") REFERENCES "Checkup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckupReportFile" ADD CONSTRAINT "CheckupReportFile_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckupReportApproval" ADD CONSTRAINT "CheckupReportApproval_checkupId_fkey" FOREIGN KEY ("checkupId") REFERENCES "Checkup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckupReportApproval" ADD CONSTRAINT "CheckupReportApproval_sourceFileId_fkey" FOREIGN KEY ("sourceFileId") REFERENCES "CheckupReportFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckupReportApproval" ADD CONSTRAINT "CheckupReportApproval_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
