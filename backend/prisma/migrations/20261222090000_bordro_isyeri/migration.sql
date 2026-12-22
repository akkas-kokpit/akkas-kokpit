-- Bordroda yazan işveren / işyeri bilgileri ve maaş ödeme tarihi

-- AlterTable
ALTER TABLE "PayrollPeriod" ADD COLUMN "paymentDate" DATE;

-- CreateTable
CREATE TABLE "PayrollWorkplace" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER,
    "tradeName" TEXT,
    "sgkWorkplaceNo" TEXT,
    "taxOffice" TEXT,
    "taxNumber" TEXT,
    "address" TEXT,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollWorkplace_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayrollWorkplace_companyId_key" ON "PayrollWorkplace"("companyId");

-- AddForeignKey
ALTER TABLE "PayrollWorkplace" ADD CONSTRAINT "PayrollWorkplace_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "GroupCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollWorkplace" ADD CONSTRAINT "PayrollWorkplace_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
