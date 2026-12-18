-- İSG firmaları artık herkes için tek liste: firma bir kez bulunur, sorumlu
-- uzman atanır (boş olabilir = atanmamış). OSGB birimli carilerden aktarılır.

-- Aynı ad iki uzmanda kayıtlıysa (ilk sürümde mümkündü) ilk eklenen kalır,
-- sonrakilerin anahtarına numarası eklenir ki tekil kısıt kurulabilsin.
UPDATE "IsgFirm" f SET "matchKey" = f."matchKey" || ' #' || f."id"
WHERE EXISTS (
  SELECT 1 FROM "IsgFirm" o WHERE o."matchKey" = f."matchKey" AND o."id" < f."id"
);

-- Aynı cari iki kez bağlandıysa sonrakilerin bağlantısı kaldırılır
UPDATE "IsgFirm" f SET "customerId" = NULL
WHERE f."customerId" IS NOT NULL AND EXISTS (
  SELECT 1 FROM "IsgFirm" o WHERE o."customerId" = f."customerId" AND o."id" < f."id"
);

-- DropIndex
DROP INDEX "IsgFirm_expertId_matchKey_key";

-- AlterTable
ALTER TABLE "IsgFirm" ALTER COLUMN "expertId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "IsgFirm_matchKey_key" ON "IsgFirm"("matchKey");

-- CreateIndex
CREATE UNIQUE INDEX "IsgFirm_customerId_key" ON "IsgFirm"("customerId");
