-- CreateTable
CREATE TABLE "DailyEntryPhoto" (
    "id" SERIAL NOT NULL,
    "entryId" INTEGER NOT NULL,
    "storedName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyEntryPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DailyEntryPhoto_storedName_key" ON "DailyEntryPhoto"("storedName");

-- CreateIndex
CREATE INDEX "DailyEntryPhoto_entryId_idx" ON "DailyEntryPhoto"("entryId");

-- AddForeignKey
ALTER TABLE "DailyEntryPhoto" ADD CONSTRAINT "DailyEntryPhoto_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "DailyEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
