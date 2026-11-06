-- CreateEnum
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "UserLeave" ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decidedById" INTEGER,
ADD COLUMN     "decisionNote" TEXT,
ADD COLUMN     "deductAnnual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "status" "LeaveStatus" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN     "workDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
ALTER COLUMN "type" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "UserLeave_status_idx" ON "UserLeave"("status");

-- AddForeignKey
ALTER TABLE "UserLeave" ADD CONSTRAINT "UserLeave_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
