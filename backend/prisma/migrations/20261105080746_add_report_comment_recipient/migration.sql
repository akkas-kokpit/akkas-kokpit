-- AlterTable
ALTER TABLE "ReportComment" ADD COLUMN     "toUserId" INTEGER;

-- CreateIndex
CREATE INDEX "ReportComment_toUserId_idx" ON "ReportComment"("toUserId");

-- AddForeignKey
ALTER TABLE "ReportComment" ADD CONSTRAINT "ReportComment_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
