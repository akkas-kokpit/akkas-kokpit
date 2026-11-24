-- AlterTable
ALTER TABLE "PersonnelProfile" ADD COLUMN     "leaveGrantNotifiedFor" DATE;

-- AlterTable
ALTER TABLE "UserLeave" ADD COLUMN     "reminderSentAt" TIMESTAMP(3);
