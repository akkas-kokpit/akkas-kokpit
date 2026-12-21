-- Toplu Puantaj Girişi: fişin bağlantı alanları

-- AlterTable
ALTER TABLE "PayrollTimesheet" ADD COLUMN "costCenter" TEXT,
ADD COLUMN "projectCode" TEXT,
ADD COLUMN "authCode" TEXT;
