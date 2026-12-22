-- Banka ödeme listesi: firmanın maaş hesabı ve listenin firması

-- AlterTable
ALTER TABLE "PayrollWorkplace" ADD COLUMN "bankName" TEXT,
ADD COLUMN "bankIban" TEXT;

-- AlterTable
ALTER TABLE "PayrollBankExport" ADD COLUMN "companyId" INTEGER,
ADD COLUMN "allCompanies" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "description" TEXT;

-- AddForeignKey
ALTER TABLE "PayrollBankExport" ADD CONSTRAINT "PayrollBankExport_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "GroupCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;
