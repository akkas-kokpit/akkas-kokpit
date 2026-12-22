-- Personel İcra/Nafaka Takibi (DİA PER1090)

-- CreateEnum
CREATE TYPE "PayrollGarnishmentType" AS ENUM ('ICRA', 'NAFAKA');

-- AlterTable
ALTER TABLE "PayrollSlip" ADD COLUMN "garnishmentDeduction" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PayrollGarnishment" (
    "id" SERIAL NOT NULL,
    "type" "PayrollGarnishmentType" NOT NULL,
    "fileNo" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "userId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "endDate" DATE,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "office" TEXT,
    "bankName" TEXT,
    "accountNo" TEXT,
    "creditor" TEXT,
    "iban" TEXT,
    "note" TEXT,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "previouslyPaid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "monthlyAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "ratio" TEXT NOT NULL DEFAULT '1/4',
    "createdById" INTEGER,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollGarnishment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollGarnishmentDeduction" (
    "id" SERIAL NOT NULL,
    "garnishmentId" INTEGER NOT NULL,
    "periodId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollGarnishmentDeduction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayrollGarnishment_userId_idx" ON "PayrollGarnishment"("userId");
CREATE UNIQUE INDEX "PayrollGarnishmentDeduction_garnishmentId_periodId_key" ON "PayrollGarnishmentDeduction"("garnishmentId", "periodId");
CREATE INDEX "PayrollGarnishmentDeduction_periodId_userId_idx" ON "PayrollGarnishmentDeduction"("periodId", "userId");

-- AddForeignKey
ALTER TABLE "PayrollGarnishment" ADD CONSTRAINT "PayrollGarnishment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PayrollGarnishment" ADD CONSTRAINT "PayrollGarnishment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayrollGarnishment" ADD CONSTRAINT "PayrollGarnishment_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayrollGarnishmentDeduction" ADD CONSTRAINT "PayrollGarnishmentDeduction_garnishmentId_fkey" FOREIGN KEY ("garnishmentId") REFERENCES "PayrollGarnishment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PayrollGarnishmentDeduction" ADD CONSTRAINT "PayrollGarnishmentDeduction_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PayrollPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;
