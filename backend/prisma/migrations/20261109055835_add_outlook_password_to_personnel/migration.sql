-- AlterEnum
ALTER TYPE "SensitiveField" ADD VALUE 'OUTLOOK_PASSWORD';

-- AlterTable
ALTER TABLE "PersonnelProfile" ADD COLUMN     "outlookPasswordEnc" TEXT,
ADD COLUMN     "outlookPasswordUpdatedAt" TIMESTAMP(3);
