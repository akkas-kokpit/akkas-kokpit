-- CreateEnum
CREATE TYPE "PersonnelAccountKind" AS ENUM ('GMAIL', 'OUTLOOK');

-- AlterTable
ALTER TABLE "PersonnelGmailAccount" ADD COLUMN     "kind" "PersonnelAccountKind" NOT NULL DEFAULT 'GMAIL';
