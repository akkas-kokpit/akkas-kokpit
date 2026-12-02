-- Kargo firmalarının takip adresleri firmaların kendi sitelerine çevrildi.
-- Yalnızca hâlâ ilk kurulumdaki 17track adresinde duranlar değişir;
-- Kargo Ayarları'ndan elle değiştirilmiş adreslere dokunulmaz.
UPDATE "ShipmentCarrier" AS c
SET "trackingUrl" = v.url, "updatedAt" = CURRENT_TIMESTAMP
FROM (VALUES
    ('Yurtiçi Kargo', 'https://www.yurticikargo.com/'),
    ('Aras Kargo', 'https://www.araskargo.com.tr/'),
    ('MNG / DHL eCommerce', 'https://www.dhlecommerce.com.tr/gonderitakip'),
    ('PTT Kargo', 'https://www.ptt.gov.tr/'),
    ('Sürat Kargo', 'https://suratkargo.com.tr/KargoTakip/')
) AS v(name, url)
WHERE c."name" = v.name
  AND c."trackingUrl" = 'https://t.17track.net/tr#nums={takipNo}';

-- MNG artık DHL eCommerce adıyla çalışıyor
UPDATE "ShipmentCarrier"
SET "name" = 'DHL eCommerce (MNG)', "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'MNG / DHL eCommerce'
  AND NOT EXISTS (SELECT 1 FROM "ShipmentCarrier" WHERE "name" = 'DHL eCommerce (MNG)');

-- Trendyol Express: yoksa eklenir, 17track ya da Ordertracker adresindeyse düzeltilir
INSERT INTO "ShipmentCarrier" ("name", "trackingUrl", "sortOrder", "updatedAt")
SELECT 'Trendyol Express', 'https://trendyolexpress.com/',
       COALESCE(MAX("sortOrder"), -1) + 1, CURRENT_TIMESTAMP
FROM "ShipmentCarrier"
ON CONFLICT ("name") DO UPDATE
SET "trackingUrl" = EXCLUDED."trackingUrl", "updatedAt" = CURRENT_TIMESTAMP
WHERE "ShipmentCarrier"."trackingUrl" IN (
    'https://t.17track.net/tr#nums={takipNo}',
    'https://www.ordertracker.com/tr/track/{takipNo}'
);