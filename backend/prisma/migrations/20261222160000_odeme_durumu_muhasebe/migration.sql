-- Bankadan dönen ödemeler ve muhasebe fişi

-- AlterTable
ALTER TABLE "PayrollSlip" ADD COLUMN "paymentStatus" TEXT,
ADD COLUMN "paymentNote" TEXT,
ADD COLUMN "paymentStatusAt" TIMESTAMP(3),
ADD COLUMN "paymentStatusById" INTEGER,
ADD COLUMN "accountingExportedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PayrollAccountingAccount" (
    "key" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "updatedById" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollAccountingAccount_pkey" PRIMARY KEY ("key")
);

-- AddForeignKey
ALTER TABLE "PayrollSlip" ADD CONSTRAINT "PayrollSlip_paymentStatusById_fkey" FOREIGN KEY ("paymentStatusById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAccountingAccount" ADD CONSTRAINT "PayrollAccountingAccount_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
