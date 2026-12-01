-- AlterTable
ALTER TABLE "Visit" ADD COLUMN     "companions" TEXT[] DEFAULT ARRAY[]::TEXT[];
