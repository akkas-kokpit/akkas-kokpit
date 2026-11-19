-- Teklifler: şablon adı ve etiketleri, teklif/sözleşme ek bilgileri, OSGB alanı

-- AlterTable
ALTER TABLE "OfferTemplate" ADD COLUMN "label" TEXT,
ADD COLUMN "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN "totalPrice" INTEGER,
ADD COLUMN "details" JSONB;

-- AlterTable
ALTER TABLE "OfferContract" ADD COLUMN "details" JSONB;

-- KVKK şablonlarının etiketleri ve sözleşme seçeneklerinin adları
UPDATE "OfferTemplate" SET "tags" = ARRAY['teklif_no','musteri_unvani','teklif_tarihi','fiyat']
WHERE "storedName" = 'asset:kvkk-prokvk-teklif.docx';
UPDATE "OfferTemplate" SET "tags" = ARRAY['teklif_no','musteri_unvani','teklif_tarihi_nokta','fiyat']
WHERE "storedName" = 'asset:kvkk-danismanlik-teklif.docx';
UPDATE "OfferTemplate" SET "label" = 'Yeni firma', "tags" = ARRAY['musteri_unvani','musteri_adresi','fiyat','fiyat_yaziyla','sozlesme_tarihi']
WHERE "storedName" = 'asset:kvkk-prokvk-sozlesme-yeni.docx';
UPDATE "OfferTemplate" SET "label" = 'Mevcut firma', "tags" = ARRAY['musteri_unvani','musteri_adresi','fiyat','fiyat_yaziyla','sozlesme_tarihi']
WHERE "storedName" = 'asset:kvkk-prokvk-sozlesme-mevcut.docx';
-- Sonradan yüklenmiş sözleşme şablonlarına varsayılan adlar
UPDATE "OfferTemplate" SET "label" = 'Yeni firma' WHERE "kind" = 'CONTRACT_NEW' AND "label" IS NULL;
UPDATE "OfferTemplate" SET "label" = 'Mevcut firma' WHERE "kind" = 'CONTRACT_EXISTING' AND "label" IS NULL;

-- OSGB alanı, teklif türü ve hazır şablonlar
INSERT INTO "OfferArea" ("name", "code", "startNumber", "nextNumber", "sortOrder", "updatedAt")
VALUES ('OSGB', 'OSG', 10000, 10000, 2, CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "OfferType" ("areaId", "name", "priceUnit", "sortOrder", "updatedAt")
SELECT "id", 'İş Güvenliği OSGB', 'MONTHLY', 1, CURRENT_TIMESTAMP FROM "OfferArea" WHERE "name" = 'OSGB'
ON CONFLICT ("areaId", "name") DO NOTHING;

INSERT INTO "OfferTemplate" ("typeId", "kind", "label", "tags", "fileName", "storedName", "size")
SELECT t."id", v."kind"::"OfferTemplateKind", v."label", v."tags", v."fileName", v."storedName", 0
FROM "OfferType" t
JOIN "OfferArea" a ON a."id" = t."areaId" AND a."name" = 'OSGB'
JOIN (VALUES
  ('OFFER', NULL, ARRAY['musteri_unvani','teklif_tarihi_nokta','tehlike_sinifi','calisan_sayisi','kisi_araligi','fiyat','ilave_kisi_fiyati','toplam_fiyat'], 'OSGB Fiyat Teklifi.docx', 'asset:osgb-isg-hekim-teklif.docx'),
  ('CONTRACT_NEW', 'Sözleşme', ARRAY['musteri_unvani','musteri_adresi','kisi_araligi','fiyat','ilave_kisi_fiyati','sozlesme_tarihi_nokta'], 'OSGB Sözleşmesi.docx', 'asset:osgb-sozlesme.docx'),
  ('CONTRACT_EXISTING', 'Sözleşme + Mail Order formu', ARRAY['musteri_unvani','musteri_adresi','kisi_araligi','fiyat','ilave_kisi_fiyati','sozlesme_tarihi_nokta'], 'OSGB Sözleşmesi (Mail Order formlu).docx', 'asset:osgb-sozlesme-mail-order.docx'),
  ('EXTRA', 'Mail Order formu', ARRAY['musteri_unvani'], 'Mail Order Formu.docx', 'asset:osgb-mail-order.docx')
) AS v("kind", "label", "tags", "fileName", "storedName") ON t."name" = 'İş Güvenliği OSGB'
ON CONFLICT ("storedName") DO NOTHING;
