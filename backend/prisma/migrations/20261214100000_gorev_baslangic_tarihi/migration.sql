-- Görevlere isteğe bağlı başlangıç tarihi (zaman çizelgesi / Gantt için)
-- AlterEnum
ALTER TYPE "TaskEventType" ADD VALUE 'START_DATE_CHANGED';

-- AlterTable
ALTER TABLE "Task" ADD COLUMN "startDate" DATE;
