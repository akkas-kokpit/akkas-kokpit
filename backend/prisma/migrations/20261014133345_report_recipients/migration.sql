/*
  Warnings:

  - You are about to drop the column `managerId` on the `User` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "User" DROP CONSTRAINT "User_managerId_fkey";

-- DropIndex
DROP INDEX "User_managerId_idx";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "managerId";

-- CreateTable
CREATE TABLE "ReportRecipient" (
    "reportId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,

    CONSTRAINT "ReportRecipient_pkey" PRIMARY KEY ("reportId","userId")
);

-- CreateIndex
CREATE INDEX "ReportRecipient_userId_idx" ON "ReportRecipient"("userId");

-- AddForeignKey
ALTER TABLE "ReportRecipient" ADD CONSTRAINT "ReportRecipient_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "DailyReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportRecipient" ADD CONSTRAINT "ReportRecipient_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
