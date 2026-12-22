-- Bordro: ücret kartı, dönem, puantaj, ek ödeme/kesinti, bordro satırı

-- CreateEnum
CREATE TYPE "PayrollPeriodStatus" AS ENUM ('OPEN', 'CALCULATED', 'CLOSED');

-- CreateEnum
CREATE TYPE "PayrollTimesheetStatus" AS ENUM ('DRAFT', 'APPROVED');

-- CreateEnum
CREATE TYPE "PayrollAdjustmentKind" AS ENUM ('GROSS_EARNING', 'NET_EARNING', 'NET_DEDUCTION');

-- CreateEnum
CREATE TYPE "PayrollTreasuryDiscount" AS ENUM ('NONE', 'STANDARD', 'MANUFACTURING');

-- CreateTable
CREATE TABLE "PayrollWageCard" (
    "userId" INTEGER NOT NULL,
    "monthlyGross" DECIMAL(14,2) NOT NULL,
    "besEnrolled" BOOLEAN NOT NULL DEFAULT false,
    "disabilityDegree" INTEGER NOT NULL DEFAULT 0,
    "treasuryDiscount" "PayrollTreasuryDiscount" NOT NULL DEFAULT 'STANDARD',
    "openingTaxBase" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "openingYear" INTEGER,
    "openingMonth" INTEGER,
    "note" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollWageCard_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PayrollPeriod" (
    "id" SERIAL NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" "PayrollPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "calculatedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollTimesheet" (
    "id" SERIAL NOT NULL,
    "periodId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "status" "PayrollTimesheetStatus" NOT NULL DEFAULT 'DRAFT',
    "workedDays" INTEGER NOT NULL DEFAULT 0,
    "weekendDays" INTEGER NOT NULL DEFAULT 0,
    "holidayDays" INTEGER NOT NULL DEFAULT 0,
    "annualLeaveDays" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "paidLeaveDays" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "sickDays" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "unpaidLeaveDays" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "absentDays" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "outOfEmploymentDays" INTEGER NOT NULL DEFAULT 0,
    "premiumDays" INTEGER NOT NULL DEFAULT 30,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "weekendWorkMinutes" INTEGER NOT NULL DEFAULT 0,
    "holidayWorkDays" INTEGER NOT NULL DEFAULT 0,
    "lateMinutes" INTEGER NOT NULL DEFAULT 0,
    "lateDeductionMinutes" INTEGER NOT NULL DEFAULT 0,
    "noAttendanceData" BOOLEAN NOT NULL DEFAULT false,
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "generatedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollTimesheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollAdjustment" (
    "id" SERIAL NOT NULL,
    "periodId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "kind" "PayrollAdjustmentKind" NOT NULL,
    "title" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollSlip" (
    "id" SERIAL NOT NULL,
    "periodId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "monthlyGross" DECIMAL(14,2) NOT NULL,
    "premiumDays" INTEGER NOT NULL,
    "baseSalary" DECIMAL(14,2) NOT NULL,
    "overtimePay" DECIMAL(14,2) NOT NULL,
    "weekendPay" DECIMAL(14,2) NOT NULL,
    "holidayPay" DECIMAL(14,2) NOT NULL,
    "lateDeduction" DECIMAL(14,2) NOT NULL,
    "grossAdjustments" DECIMAL(14,2) NOT NULL,
    "grossEarnings" DECIMAL(14,2) NOT NULL,
    "sgkBase" DECIMAL(14,2) NOT NULL,
    "employeeSgk" DECIMAL(14,2) NOT NULL,
    "employeeUnemployment" DECIMAL(14,2) NOT NULL,
    "disabilityDeduction" DECIMAL(14,2) NOT NULL,
    "incomeTaxBase" DECIMAL(14,2) NOT NULL,
    "cumulativeTaxBaseBefore" DECIMAL(14,2) NOT NULL,
    "cumulativeTaxBaseAfter" DECIMAL(14,2) NOT NULL,
    "incomeTaxCalculated" DECIMAL(14,2) NOT NULL,
    "minimumWageIncomeTaxExemption" DECIMAL(14,2) NOT NULL,
    "incomeTaxPayable" DECIMAL(14,2) NOT NULL,
    "stampTaxCalculated" DECIMAL(14,2) NOT NULL,
    "minimumWageStampExemption" DECIMAL(14,2) NOT NULL,
    "stampTaxPayable" DECIMAL(14,2) NOT NULL,
    "netBeforeBes" DECIMAL(14,2) NOT NULL,
    "besDeduction" DECIMAL(14,2) NOT NULL,
    "netPay" DECIMAL(14,2) NOT NULL,
    "netEarnings" DECIMAL(14,2) NOT NULL,
    "netDeductions" DECIMAL(14,2) NOT NULL,
    "payable" DECIMAL(14,2) NOT NULL,
    "employerSgk" DECIMAL(14,2) NOT NULL,
    "employerUnemployment" DECIMAL(14,2) NOT NULL,
    "treasuryDiscount" DECIMAL(14,2) NOT NULL,
    "employerCost" DECIMAL(14,2) NOT NULL,
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollSlip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayrollPeriod_year_month_key" ON "PayrollPeriod"("year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollTimesheet_periodId_userId_key" ON "PayrollTimesheet"("periodId", "userId");

-- CreateIndex
CREATE INDEX "PayrollAdjustment_periodId_userId_idx" ON "PayrollAdjustment"("periodId", "userId");

-- CreateIndex
CREATE INDEX "PayrollSlip_userId_idx" ON "PayrollSlip"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollSlip_periodId_userId_key" ON "PayrollSlip"("periodId", "userId");

-- AddForeignKey
ALTER TABLE "PayrollWageCard" ADD CONSTRAINT "PayrollWageCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollWageCard" ADD CONSTRAINT "PayrollWageCard_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPeriod" ADD CONSTRAINT "PayrollPeriod_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollTimesheet" ADD CONSTRAINT "PayrollTimesheet_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PayrollPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollTimesheet" ADD CONSTRAINT "PayrollTimesheet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollTimesheet" ADD CONSTRAINT "PayrollTimesheet_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PayrollPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollSlip" ADD CONSTRAINT "PayrollSlip_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "PayrollPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollSlip" ADD CONSTRAINT "PayrollSlip_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
