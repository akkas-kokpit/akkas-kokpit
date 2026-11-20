-- AlterTable
ALTER TABLE "UserLeave" ADD COLUMN     "attendanceCheckedAt" TIMESTAMP(3),
ADD COLUMN     "attendanceDetail" TEXT,
ADD COLUMN     "attendanceResolvedAt" TIMESTAMP(3),
ADD COLUMN     "attendanceResolvedById" INTEGER,
ADD COLUMN     "attendanceStatus" TEXT,
ADD COLUMN     "realizedAt" TIMESTAMP(3);
