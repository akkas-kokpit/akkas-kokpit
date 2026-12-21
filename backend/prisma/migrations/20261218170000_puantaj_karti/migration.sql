-- Puantaj kartı: ücret yöntemi, ek çalışma türleri, eksik gün nedeni

-- CreateEnum
CREATE TYPE "PayrollPaymentMethod" AS ENUM ('GROSS', 'NET');

-- AlterTable
ALTER TABLE "PayrollWageCard" ADD COLUMN "paymentMethod" "PayrollPaymentMethod" NOT NULL DEFAULT 'GROSS',
ADD COLUMN "monthlyNet" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "PayrollTimesheet" ADD COLUMN "overtime2Minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "nightWorkMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "employerPaidSickDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "missingDayReason" TEXT,
ADD COLUMN "shortWorkDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "remoteWorkDays" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PayrollSlip" ADD COLUMN "overtime2Pay" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN "nightWorkPay" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN "employerSickPay" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN "paymentMethod" "PayrollPaymentMethod" NOT NULL DEFAULT 'GROSS';

-- AlterTable
ALTER TABLE "PayrollTimesheet" ADD COLUMN "wageAmount" DECIMAL(14,2),
ADD COLUMN "paymentMethod" "PayrollPaymentMethod";
