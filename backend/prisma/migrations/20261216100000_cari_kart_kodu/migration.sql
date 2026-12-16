-- DİA cari kart kodu (grup şirketine göre): Cari Aktarımı yazar, firmalar önce bununla eşleşir
CREATE TABLE "CustomerCode" (
    "id" SERIAL NOT NULL,
    "customerId" INTEGER NOT NULL,
    "unit" TEXT NOT NULL,
    "unitKey" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerCode_unitKey_code_key" ON "CustomerCode"("unitKey", "code");
CREATE INDEX "CustomerCode_customerId_idx" ON "CustomerCode"("customerId");

ALTER TABLE "CustomerCode" ADD CONSTRAINT "CustomerCode_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Mevcut firmalar: Cari Borçlar yüklemelerinde kaydedilmiş cari kodları, eşleştikleri Kişiler
-- firmasına yazılır (grup şirketi + kod başına en son yükleme). Birleştirilmiş firma asıl firmaya.
-- Hiçbir şey silinmez ya da değişmez; yalnız kod eklenir.
INSERT INTO "CustomerCode" ("customerId", "unit", "unitKey", "code", "updatedAt")
SELECT DISTINCT ON (x."unitKey", x."code") x."customerId", x."unit", x."unitKey", x."code", CURRENT_TIMESTAMP
FROM (
    SELECT COALESCE(c."mergedIntoId", c."id") AS "customerId",
           COALESCE(NULLIF(b."unit", ''), split_part(b."firmKey", '|', 2)) AS "unit",
           split_part(b."firmKey", '|', 2) AS "unitKey",
           upper(regexp_replace(b."code", '\s', '', 'g')) AS "code",
           b."importId"
    FROM "ReceivableBalance" b
    JOIN "Customer" c ON c."id" = b."customerId"
    WHERE b."code" IS NOT NULL AND btrim(b."code") <> '' AND split_part(b."firmKey", '|', 2) <> ''
) x
ORDER BY x."unitKey", x."code", x."importId" DESC
ON CONFLICT ("unitKey", "code") DO NOTHING;
