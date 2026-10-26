/*
  Warnings:

  - You are about to drop the column `kitchenHygieneCertificate` on the `Checkup` table. All the data in the column will be lost.
  - You are about to drop the column `kitchenHygieneCertificateNote` on the `Checkup` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Checkup" DROP COLUMN "kitchenHygieneCertificate",
DROP COLUMN "kitchenHygieneCertificateNote";
