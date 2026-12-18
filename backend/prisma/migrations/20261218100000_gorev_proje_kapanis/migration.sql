-- Görev Yönetimi: göreve isteğe bağlı proje ve kapanış zamanı.
-- Yalnızca WorkTask tablosu değişir; Project tablosunda sütun değişmez.

-- AlterTable
ALTER TABLE "WorkTask" ADD COLUMN "closedAt" TIMESTAMP(3),
ADD COLUMN "projectId" INTEGER;

-- Önceden kapanmış görevler: tamamlananlar tamamlandığı an, iptaller son güncelleme
UPDATE "WorkTask" SET "closedAt" = "completedAt" WHERE "status" = 'DONE';
UPDATE "WorkTask" SET "closedAt" = "updatedAt" WHERE "status" = 'CANCELLED';

-- CreateIndex
CREATE INDEX "WorkTask_projectId_idx" ON "WorkTask"("projectId");
CREATE INDEX "WorkTask_closedAt_idx" ON "WorkTask"("closedAt");

-- AddForeignKey
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
