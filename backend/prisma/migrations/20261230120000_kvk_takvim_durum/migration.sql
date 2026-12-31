-- Akkaş KVK Takvim: gidildi / gidilmedi, not ve uzmanın firmaya verdiği kısa ad

-- CreateEnum
CREATE TYPE "KvkCellStatus" AS ENUM ('PLANNED', 'DONE', 'MISSED');

-- AlterTable
ALTER TABLE "KvkCalendarCell" ADD COLUMN "note" TEXT,
ADD COLUMN "status" "KvkCellStatus" NOT NULL DEFAULT 'PLANNED';

-- AlterTable
ALTER TABLE "KvkListedFirm" ADD COLUMN "shortName" TEXT;
