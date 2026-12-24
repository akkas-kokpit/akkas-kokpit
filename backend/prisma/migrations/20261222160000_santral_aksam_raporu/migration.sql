-- CreateTable
CREATE TABLE "SwitchboardDailyReport" (
    "id" SERIAL NOT NULL,
    "reportDate" DATE NOT NULL,
    "cutoffAt" TIMESTAMP(3) NOT NULL,
    "callCount" INTEGER NOT NULL,
    "callbackCount" INTEGER NOT NULL,
    "fileName" TEXT NOT NULL,
    "file" BYTEA NOT NULL,
    "mailStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "mailTo" TEXT,
    "mailAttempts" INTEGER NOT NULL DEFAULT 0,
    "mailTriedAt" TIMESTAMP(3),
    "mailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SwitchboardDailyReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SwitchboardDailyReport_reportDate_key" ON "SwitchboardDailyReport"("reportDate");
