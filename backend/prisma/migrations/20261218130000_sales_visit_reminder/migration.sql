-- CreateTable
CREATE TABLE "SalesVisitReminder" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "reminderDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "devices" INTEGER NOT NULL DEFAULT 0,
    "dayCount" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesVisitReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesVisitReminder_reminderDate_idx" ON "SalesVisitReminder"("reminderDate");

-- CreateIndex
CREATE UNIQUE INDEX "SalesVisitReminder_userId_reminderDate_key" ON "SalesVisitReminder"("userId", "reminderDate");

-- AddForeignKey
ALTER TABLE "SalesVisitReminder" ADD CONSTRAINT "SalesVisitReminder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
