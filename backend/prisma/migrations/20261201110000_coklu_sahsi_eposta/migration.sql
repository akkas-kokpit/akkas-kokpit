-- Şahsi e-posta artık liste: kişinin birden fazla şahsi e-postası olabilir.
-- Mevcut tek e-posta listenin ilk elemanı olarak taşınır, eski sütun sonra silinir.

-- AlterTable
ALTER TABLE "PersonnelProfile" ADD COLUMN     "personalEmails" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Veri taşıma
UPDATE "PersonnelProfile"
SET "personalEmails" = ARRAY[lower(btrim("personalEmail"))]
WHERE "personalEmail" IS NOT NULL AND btrim("personalEmail") <> '';

-- AlterTable
ALTER TABLE "PersonnelProfile" DROP COLUMN "personalEmail";
