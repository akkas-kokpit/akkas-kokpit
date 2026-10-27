-- CreateEnum
CREATE TYPE "SensitiveAction" AS ENUM ('VIEW', 'UPDATE', 'CLEAR');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SensitiveField" ADD VALUE 'TC_NO';
ALTER TYPE "SensitiveField" ADD VALUE 'IBAN';
ALTER TYPE "SensitiveField" ADD VALUE 'DEPENDENT_TC_NO';

-- AlterTable
ALTER TABLE "SensitiveAccessLog" ADD COLUMN     "action" "SensitiveAction" NOT NULL DEFAULT 'VIEW',
ADD COLUMN     "dependentId" INTEGER;
