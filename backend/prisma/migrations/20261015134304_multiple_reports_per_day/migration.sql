-- DropIndex
DROP INDEX "DailyReport_userId_reportDate_key";

-- CreateIndex
CREATE INDEX "DailyReport_userId_reportDate_idx" ON "DailyReport"("userId", "reportDate");
