-- Check-Up formunda adres il / ilçe / açık adres olarak ayrıldı
ALTER TABLE "Checkup" ADD COLUMN "city" TEXT;
ALTER TABLE "Checkup" ADD COLUMN "district" TEXT;

-- Mevcut kayıtlar: firma listesinde (Customer) aynı ünvanla kayıtlı firmanın il / ilçesi alınır.
-- Eşleşmeyenler boş kalır, formdan seçilir. Mevcut adresler değişmez.
UPDATE "Checkup" AS c
SET "city" = cu."city", "district" = cu."district"
FROM (
  SELECT DISTINCT ON (lower(trim("name"))) lower(trim("name")) AS "key", "city", "district"
  FROM "Customer"
  WHERE "city" IS NOT NULL
  ORDER BY lower(trim("name")), "isActive" DESC, "id"
) AS cu
WHERE c."city" IS NULL AND lower(trim(c."companyName")) = cu."key";
