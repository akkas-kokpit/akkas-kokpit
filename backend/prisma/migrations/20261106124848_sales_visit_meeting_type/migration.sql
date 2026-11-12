-- CreateEnum
CREATE TYPE "SalesMeetingType" AS ENUM ('IN_PERSON', 'ONLINE');

-- AlterTable
ALTER TABLE "SalesVisit" ADD COLUMN     "meetingType" "SalesMeetingType";
