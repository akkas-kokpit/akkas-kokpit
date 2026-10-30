/*
  Warnings:

  - The values [ISO_18001,HYGIENE,HALAL] on the enum `QualityCertificate` will be removed. If these variants are still used in the database, this will fail.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "QualityCertificate_new" AS ENUM ('ISO_9001', 'ISO_10002', 'ISO_14001', 'ISO_45001', 'ISO_22000', 'ISO_27001', 'ISO_50001');
ALTER TABLE "public"."Checkup" ALTER COLUMN "qualityCertificates" DROP DEFAULT;
ALTER TABLE "Checkup" ALTER COLUMN "qualityCertificates" TYPE "QualityCertificate_new"[] USING ("qualityCertificates"::text::"QualityCertificate_new"[]);
ALTER TYPE "QualityCertificate" RENAME TO "QualityCertificate_old";
ALTER TYPE "QualityCertificate_new" RENAME TO "QualityCertificate";
DROP TYPE "public"."QualityCertificate_old";
ALTER TABLE "Checkup" ALTER COLUMN "qualityCertificates" SET DEFAULT ARRAY[]::"QualityCertificate"[];
COMMIT;
