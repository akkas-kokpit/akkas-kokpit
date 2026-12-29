-- Uzmanın eklediği firma ona atanmış sayılmaz: ekleyen "createdById" olur, atama boşalır.
-- Firma uzmanın listesinde ve takviminde aynen kalır (liste satırları 20261229090000 ile açıldı).
UPDATE "IsgFirm"
SET "createdById" = "expertId", "expertId" = NULL
WHERE "isPrivate" = true AND "customerId" IS NULL AND "expertId" IS NOT NULL;
