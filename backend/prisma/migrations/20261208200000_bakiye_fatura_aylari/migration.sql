-- Ay ay açık faturalar (ödeme takviminde "ödemedi" ayları)
ALTER TABLE "ReceivableBalance" ADD COLUMN "invoiceMonths" JSONB;
