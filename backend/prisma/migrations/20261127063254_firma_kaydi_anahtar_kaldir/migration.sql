/*
  Warnings:

  - You are about to drop the column `nameKey` on the `Customer` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "Customer_nameKey_idx";

-- AlterTable
ALTER TABLE "Customer" DROP COLUMN "nameKey";
