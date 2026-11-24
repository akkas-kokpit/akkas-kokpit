-- OSGB teklif türünün adı: "İş Güvenliği OSGB" (dosya adı ve e-posta konusu "İş Güvenliği OSGB Teklifi" olur)
UPDATE "OfferType" SET "name" = 'İş Güvenliği OSGB', "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'İş Güvenliği & İş Yeri Hekimi'
  AND "areaId" IN (SELECT "id" FROM "OfferArea" WHERE "name" = 'OSGB');
