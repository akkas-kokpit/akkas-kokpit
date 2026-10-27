-- AlterTable
ALTER TABLE "Checkup" ADD COLUMN     "contactPersons" JSONB NOT NULL DEFAULT '[]';
