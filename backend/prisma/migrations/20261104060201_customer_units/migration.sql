-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "units" TEXT[] DEFAULT ARRAY[]::TEXT[];
