-- CreateEnum
CREATE TYPE "PdksEventType" AS ENUM ('CLOCK_IN', 'BREAK_START', 'BREAK_END', 'CLOCK_OUT');

-- CreateEnum
CREATE TYPE "PdksSessionStatus" AS ENUM ('ACTIVE', 'COMPLETED');

-- CreateTable
CREATE TABLE "PdksWorkSession" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "status" "PdksSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PdksWorkSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PdksEvent" (
    "id" SERIAL NOT NULL,
    "sessionId" INTEGER NOT NULL,
    "type" "PdksEventType" NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PdksEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PdksWorkSchedule" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "dailyTargetMinutes" INTEGER NOT NULL DEFAULT 480,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PdksWorkSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PdksWorkSession_userId_startedAt_idx" ON "PdksWorkSession"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "PdksEvent_sessionId_occurredAt_idx" ON "PdksEvent"("sessionId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "PdksWorkSchedule_userId_key" ON "PdksWorkSchedule"("userId");

-- AddForeignKey
ALTER TABLE "PdksWorkSession" ADD CONSTRAINT "PdksWorkSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PdksEvent" ADD CONSTRAINT "PdksEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "PdksWorkSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PdksWorkSchedule" ADD CONSTRAINT "PdksWorkSchedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
