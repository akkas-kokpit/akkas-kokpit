-- Banka Maaş Ödeme Listesi

-- AlterEnum
ALTER TYPE "SensitiveAction" ADD VALUE 'EXPORT';

-- CreateTable
CREATE TABLE "PayrollBankExport" (
    "id" SERIAL NOT NULL,
    "periodId" INTEGER NOT NULL,
    "paymentDate" DATE NOT NULL,
    "branch" TEXT,
    "bankCode" TEXT,
    "branchCode" TEXT,
    "accountNumber" TEXT,
    "accountSuffix" TEXT,
    "format" TEXT NOT NULL,
    "recordCount" INTEGER NOT NULL,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollBankExport_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "PayrollSlip" ADD COLUMN "bankExportId" INTEGER;

-- CreateIndex
CREATE INDEX "PayrollBankExport_periodId_idx" ON "PayrollBankExport"("periodId");

-- AddForeignKey
ALTER TABLE "PayrollBankExport" ADD CONSTRAINT "PayrollBankExport_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PayrollPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollBankExport" ADD CONSTRAINT "PayrollBankExport_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollSlip" ADD CONSTRAINT "PayrollSlip_bankExportId_fkey" FOREIGN KEY ("bankExportId") REFERENCES "PayrollBankExport"("id") ON DELETE SET NULL ON UPDATE CASCADE;
