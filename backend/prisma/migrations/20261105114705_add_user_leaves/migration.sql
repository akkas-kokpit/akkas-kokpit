-- CreateEnum
CREATE TYPE "LeaveType" AS ENUM ('ANNUAL', 'SICK', 'EXCUSE', 'DUTY', 'UNPAID', 'OTHER');

-- CreateEnum
CREATE TYPE "LeavePeriod" AS ENUM ('FULL_DAY', 'MORNING', 'AFTERNOON', 'HOURS');

-- CreateTable
CREATE TABLE "UserLeave" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "type" "LeaveType" NOT NULL,
    "period" "LeavePeriod" NOT NULL DEFAULT 'FULL_DAY',
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "startTime" TEXT,
    "endTime" TEXT,
    "note" TEXT,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserLeave_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserLeave_userId_startDate_endDate_idx" ON "UserLeave"("userId", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "UserLeave_startDate_endDate_idx" ON "UserLeave"("startDate", "endDate");

-- AddForeignKey
ALTER TABLE "UserLeave" ADD CONSTRAINT "UserLeave_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserLeave" ADD CONSTRAINT "UserLeave_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
