-- Alt görevler: bir görev başka bir görevin altında olabilir (seviye sınırı yok)
-- AlterEnum
ALTER TYPE "TaskEventType" ADD VALUE 'SUBTASK_ADDED';

-- AlterTable
ALTER TABLE "Task" ADD COLUMN "parentId" INTEGER;

-- CreateIndex
CREATE INDEX "Task_parentId_idx" ON "Task"("parentId");

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
