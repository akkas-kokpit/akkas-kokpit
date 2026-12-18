-- CreateTable
CREATE TABLE "DailyEntryReminder" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "entryDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "devices" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyEntryReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DailyEntryReminder_entryDate_idx" ON "DailyEntryReminder"("entryDate");

-- CreateIndex
CREATE UNIQUE INDEX "DailyEntryReminder_userId_entryDate_key" ON "DailyEntryReminder"("userId", "entryDate");

-- AddForeignKey
ALTER TABLE "DailyEntryReminder" ADD CONSTRAINT "DailyEntryReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
