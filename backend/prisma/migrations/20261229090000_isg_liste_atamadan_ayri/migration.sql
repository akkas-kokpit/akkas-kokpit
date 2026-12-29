-- Atama artık uzmanın firma listesini belirlemez: liste yalnız "IsgListedFirm" satırlarıdır.
-- Bugünkü listeler aynen kalsın: uzmanın atalı olduğu için listesinde görünen firmalara satır açılır.
-- Listeden çıkarılmış (hidden) olanlarda satır zaten var, geri gelmez.
INSERT INTO "IsgListedFirm" ("expertId", "firmId")
SELECT "expertId", "id" FROM "IsgFirm" WHERE "expertId" IS NOT NULL
ON CONFLICT ("expertId", "firmId") DO NOTHING;

-- Listede olmamak artık satırın olmamasıdır
DELETE FROM "IsgListedFirm" WHERE "hidden" = true;
