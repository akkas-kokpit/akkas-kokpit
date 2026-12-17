-- Özet (fatura satırsız) liste: faturalar son ayrıntılı listeden taşınır, kaynağın tarihi
ALTER TABLE "ReceivableBalance" ADD COLUMN "invoicesFrom" TIMESTAMP(3);

-- Mevcut durum: son yükleme özet listeyse (dosyadan okunan hiçbir satırda fatura yok; ör. 15 Aralık
-- Tahsilat-9), o dosyadan okunan borçlu firmalara son ayrıntılı listedeki faturalar taşınır.
-- Taşınan satırlar ve diğer yüklemeler değişmez.
WITH last AS (
    SELECT i."id", i."createdAt" FROM "ReceivableImport" i ORDER BY i."id" DESC LIMIT 1
), file_rows AS (
    SELECT b.* FROM "ReceivableBalance" b, last
    WHERE b."importId" = last."id" AND NOT b."missing" AND b."seenAt" = last."createdAt"
), summary AS (
    SELECT 1 WHERE EXISTS (SELECT 1 FROM file_rows)
      AND NOT EXISTS (SELECT 1 FROM file_rows f WHERE f."invoices" IS NOT NULL AND jsonb_array_length(f."invoices") > 0)
), prev AS (
    SELECT DISTINCT ON (x."firmKey")
           x."firmKey", x."invoices", x."invoiceMonths", x."oldestUnpaid", x."openInvoices",
           x."invoiceMonthly", x."carryOver", COALESCE(x."invoicesFrom", x."seenAt", i."createdAt") AS "src"
    FROM "ReceivableBalance" x
    JOIN "ReceivableImport" i ON i."id" = x."importId"
    WHERE x."importId" < (SELECT "id" FROM last) AND NOT x."missing"
      AND x."invoices" IS NOT NULL AND jsonb_array_length(x."invoices") > 0
    ORDER BY x."firmKey", x."importId" DESC
)
UPDATE "ReceivableBalance" b
   SET "invoices" = p."invoices", "invoiceMonths" = p."invoiceMonths", "oldestUnpaid" = p."oldestUnpaid",
       "openInvoices" = p."openInvoices", "invoiceMonthly" = p."invoiceMonthly", "carryOver" = p."carryOver",
       "invoicesFrom" = p."src"
  FROM prev p, file_rows f
 WHERE EXISTS (SELECT 1 FROM summary)
   AND b."id" = f."id" AND b."firmKey" = p."firmKey" AND b."balance" > 0
   AND (b."invoices" IS NULL OR jsonb_array_length(b."invoices") = 0);
