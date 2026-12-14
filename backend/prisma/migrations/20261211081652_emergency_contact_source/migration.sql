-- CreateEnum
CREATE TYPE "EmergencyContactSource" AS ENUM ('PERSON_CARD', 'MY_PROFILE');

-- AlterTable
ALTER TABLE "EmergencyContact" ADD COLUMN     "source" "EmergencyContactSource" NOT NULL DEFAULT 'PERSON_CARD';
