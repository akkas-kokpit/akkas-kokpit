-- AlterEnum
ALTER TYPE "LeaveStatus" ADD VALUE 'MANAGER_APPROVED';

-- AlterTable
ALTER TABLE "UserLeave" ADD COLUMN     "managerApprovedAt" TIMESTAMP(3),
ADD COLUMN     "managerApprovedById" INTEGER;

-- AddForeignKey
ALTER TABLE "UserLeave" ADD CONSTRAINT "UserLeave_managerApprovedById_fkey" FOREIGN KEY ("managerApprovedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
