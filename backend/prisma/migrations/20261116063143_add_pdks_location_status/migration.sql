-- CreateEnum
CREATE TYPE "PdksLocationStatus" AS ENUM ('INSIDE', 'OUTSIDE', 'UNVERIFIED');

-- AlterTable
ALTER TABLE "PdksEvent" ADD COLUMN     "locationStatus" "PdksLocationStatus";
