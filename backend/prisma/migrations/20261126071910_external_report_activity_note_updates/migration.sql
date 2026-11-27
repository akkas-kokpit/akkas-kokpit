-- AlterTable
ALTER TABLE "ExternalReportActivity" ADD COLUMN     "sourceUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
