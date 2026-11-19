-- Zimmet takibini cihaz bazlı hale getirir:
--   * Kategoriler sabit listeden tabloya taşınır (ekrandan eklenebilir).
--   * Cihazın tek bir durumu olur: Zimmette / Depoda / Arızalı / Serviste.
--   * Hareket geçmişi AssetEvent tablosunda tutulur.
-- Mevcut kayıtların hiçbiri silinmez; eski alanlardaki bilgiler yeni yerlerine taşınır.

-- 1) Yeni enum'lar
CREATE TYPE "AssetStatus" AS ENUM ('ASSIGNED', 'IN_STOCK', 'FAULTY', 'IN_SERVICE');
CREATE TYPE "AssetEventType" AS ENUM ('CREATED', 'ASSIGNED', 'RETURNED', 'SENT_TO_SERVICE', 'RETURNED_FROM_SERVICE');
ALTER TYPE "AuditModule" ADD VALUE 'ASSET';

-- 2) Kategori tablosu. Eski enum'un adı tabloya lazım olduğu için önce eski enum'un adı değiştirilir.
ALTER TYPE "AssetCategory" RENAME TO "AssetCategory_old";

CREATE TABLE "AssetCategory" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetCategory_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AssetCategory_name_key" ON "AssetCategory"("name");

INSERT INTO "AssetCategory" ("name") VALUES
    ('Masaüstü bilgisayar'),
    ('Dizüstü bilgisayar'),
    ('Tablet'),
    ('Monitör'),
    ('Projeksiyon'),
    ('Cep telefonu'),
    ('Masa telefonu'),
    ('USB disk'),
    ('Kulaklık');

-- "Diğer" seçilip açıklama yazılmış kayıtlar: açıklama kendi kategorisi olur (ör. "Yazıcı").
-- Büyük/küçük harf farkı aynı kategori sayılır ("Yazıcı" ve "yazıcı" tek kategori olur).
INSERT INTO "AssetCategory" ("name")
SELECT DISTINCT ON (lower(btrim(a."categoryOther"))) btrim(a."categoryOther")
FROM "PersonnelAsset" a
WHERE a."category" = 'OTHER'
  AND NULLIF(btrim(a."categoryOther"), '') IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM "AssetCategory" c
      WHERE lower(c."name") = lower(btrim(a."categoryOther"))
  )
ORDER BY lower(btrim(a."categoryOther")), a."id";

-- "Diğer" seçilip açıklama yazılmamış kayıtlar için
INSERT INTO "AssetCategory" ("name")
SELECT 'Diğer'
WHERE EXISTS (
    SELECT 1 FROM "PersonnelAsset"
    WHERE "category" = 'OTHER' AND NULLIF(btrim("categoryOther"), '') IS NULL
)
ON CONFLICT ("name") DO NOTHING;

-- 3) Cihaz tablosuna yeni alanlar
ALTER TABLE "PersonnelAsset"
    ADD COLUMN "categoryId" INTEGER,
    ADD COLUMN "serialNumber" TEXT,
    ADD COLUMN "status" "AssetStatus" NOT NULL DEFAULT 'IN_STOCK',
    ADD COLUMN "faultNote" TEXT,
    ADD COLUMN "serviceVendor" TEXT,
    ADD COLUMN "serviceSentAt" DATE,
    ADD COLUMN "serviceExpectedAt" DATE,
    ADD COLUMN "serviceTicketNo" TEXT,
    ALTER COLUMN "userId" DROP NOT NULL,
    ALTER COLUMN "receivedAt" DROP NOT NULL;

UPDATE "PersonnelAsset" a
SET "categoryId" = c."id"
FROM "AssetCategory" c
WHERE a."category" <> 'OTHER'
  AND c."name" = CASE a."category"::text
    WHEN 'DESKTOP' THEN 'Masaüstü bilgisayar'
    WHEN 'NOTEBOOK' THEN 'Dizüstü bilgisayar'
    WHEN 'TABLET' THEN 'Tablet'
    WHEN 'MONITOR' THEN 'Monitör'
    WHEN 'PROJECTOR' THEN 'Projeksiyon'
    WHEN 'MOBILE_PHONE' THEN 'Cep telefonu'
    WHEN 'DESK_PHONE' THEN 'Masa telefonu'
    WHEN 'USB_DRIVE' THEN 'USB disk'
    WHEN 'HEADSET' THEN 'Kulaklık'
  END;

UPDATE "PersonnelAsset" a
SET "categoryId" = c."id"
FROM "AssetCategory" c
WHERE a."category" = 'OTHER'
  AND lower(c."name") = lower(COALESCE(NULLIF(btrim(a."categoryOther"), ''), 'Diğer'));

ALTER TABLE "PersonnelAsset" ALTER COLUMN "categoryId" SET NOT NULL;

-- 4) Hareket geçmişi tablosu
CREATE TABLE "AssetEvent" (
    "id" SERIAL NOT NULL,
    "assetId" INTEGER NOT NULL,
    "type" "AssetEventType" NOT NULL,
    "date" DATE NOT NULL,
    "statusAfter" "AssetStatus" NOT NULL,
    "userId" INTEGER,
    "relatedAssetId" INTEGER,
    "serviceVendor" TEXT,
    "note" TEXT,
    "reportFileName" TEXT,
    "reportFilePath" TEXT,
    "actorId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetEvent_pkey" PRIMARY KEY ("id")
);

-- 5) Mevcut zimmet kayıtlarını geçmişe taşı
-- a) Her kayıt için "zimmetlendi" hareketi; zimmet tutanağı bu harekete taşınır
INSERT INTO "AssetEvent" ("assetId", "type", "date", "statusAfter", "userId", "note", "reportFileName", "reportFilePath", "createdAt")
SELECT
    a."id",
    'ASSIGNED',
    a."receivedAt",
    'ASSIGNED',
    a."userId",
    NULLIF(concat_ws(' ',
        CASE WHEN a."isChanged" THEN 'Cihaz değiştirildi.' END,
        CASE WHEN a."hasFault" AND a."returnedAt" IS NULL THEN 'Arıza bildirildi.' END,
        CASE WHEN a."returnedAt" IS NULL THEN NULLIF(btrim(a."changeReason"), '') END
    ), ''),
    a."reportFileName",
    a."reportFilePath",
    a."createdAt"
FROM "PersonnelAsset" a
ORDER BY a."id";

-- b) İade tarihi olan kayıtlar için "iade alındı" hareketi
INSERT INTO "AssetEvent" ("assetId", "type", "date", "statusAfter", "userId", "note", "createdAt")
SELECT
    a."id",
    'RETURNED',
    a."returnedAt",
    CASE WHEN a."hasFault" THEN 'FAULTY'::"AssetStatus" ELSE 'IN_STOCK'::"AssetStatus" END,
    a."userId",
    NULLIF(btrim(a."changeReason"), ''),
    a."updatedAt"
FROM "PersonnelAsset" a
WHERE a."returnedAt" IS NOT NULL
ORDER BY a."id";

-- 6) Cihazın şu anki durumu
--    İade edilmemiş: Zimmette (personelde kalır)
--    İade edilmiş: Arıza işaretliyse Arızalı, değilse Depoda; personel ve tarih boşaltılır
UPDATE "PersonnelAsset"
SET "status" = 'ASSIGNED'
WHERE "returnedAt" IS NULL;

UPDATE "PersonnelAsset"
SET "status" = CASE WHEN "hasFault" THEN 'FAULTY'::"AssetStatus" ELSE 'IN_STOCK'::"AssetStatus" END,
    "faultNote" = CASE WHEN "hasFault" THEN NULLIF(btrim("changeReason"), '') END,
    "userId" = NULL,
    "receivedAt" = NULL
WHERE "returnedAt" IS NOT NULL;

-- 7) Personel bağlantısı artık doğrudan kullanıcıya (depodaki cihazda boş kalabilir)
ALTER TABLE "PersonnelAsset" DROP CONSTRAINT "PersonnelAsset_userId_fkey";

-- 8) Taşınan eski alanları kaldır
DROP INDEX "PersonnelAsset_category_idx";
ALTER TABLE "PersonnelAsset"
    DROP COLUMN "category",
    DROP COLUMN "categoryOther",
    DROP COLUMN "returnedAt",
    DROP COLUMN "isChanged",
    DROP COLUMN "hasFault",
    DROP COLUMN "changeReason",
    DROP COLUMN "reportFileName",
    DROP COLUMN "reportFilePath";

DROP TYPE "AssetCategory_old";

-- 9) İndeksler ve ilişkiler
CREATE INDEX "AssetEvent_assetId_date_idx" ON "AssetEvent"("assetId", "date");
CREATE INDEX "AssetEvent_userId_idx" ON "AssetEvent"("userId");
CREATE INDEX "PersonnelAsset_categoryId_idx" ON "PersonnelAsset"("categoryId");
CREATE INDEX "PersonnelAsset_status_idx" ON "PersonnelAsset"("status");

ALTER TABLE "PersonnelAsset" ADD CONSTRAINT "PersonnelAsset_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "AssetCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PersonnelAsset" ADD CONSTRAINT "PersonnelAsset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AssetEvent" ADD CONSTRAINT "AssetEvent_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "PersonnelAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssetEvent" ADD CONSTRAINT "AssetEvent_relatedAssetId_fkey" FOREIGN KEY ("relatedAssetId") REFERENCES "PersonnelAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssetEvent" ADD CONSTRAINT "AssetEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AssetEvent" ADD CONSTRAINT "AssetEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
