/*
  Warnings:

  - You are about to drop the column `contactPerson` on the `Checkup` table. All the data in the column will be lost.
  - You are about to drop the column `email` on the `Checkup` table. All the data in the column will be lost.
  - You are about to drop the column `phone` on the `Checkup` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Checkup" DROP COLUMN "contactPerson",
DROP COLUMN "email",
DROP COLUMN "phone";
