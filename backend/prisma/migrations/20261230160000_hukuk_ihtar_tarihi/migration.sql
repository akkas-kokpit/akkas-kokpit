-- İhtar tarihi (ihtarın üzerindeki tarih) gönderildiği tarihten ayrılır.
ALTER TABLE "LegalDebt" ADD COLUMN "noticeDate" DATE;

-- Bugüne kadar girilen tarih ihtar tarihidir (Excel'de gönderildiği tarih yoktu);
-- gönderildiği tarih boş başlar, sonradan elle girilir.
UPDATE "LegalDebt"
SET "noticeDate" = "noticeSentAt", "noticeSentAt" = NULL
WHERE "noticeSentAt" IS NOT NULL;
