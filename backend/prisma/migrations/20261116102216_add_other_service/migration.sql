-- AlterEnum
ALTER TYPE "SalesService" ADD VALUE 'DIGER';

-- AlterTable
ALTER TABLE "SalesVisit" ADD COLUMN     "otherService" TEXT;
