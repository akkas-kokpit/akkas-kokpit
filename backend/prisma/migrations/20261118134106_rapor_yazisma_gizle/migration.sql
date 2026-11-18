-- AlterTable
ALTER TABLE "ReportComment" ADD COLUMN     "hiddenFromIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
