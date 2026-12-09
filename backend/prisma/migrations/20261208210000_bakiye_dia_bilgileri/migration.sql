-- Açık faturalar tek tek ve DİA'daki diğer sütunlar (yalnız gösterilir)
ALTER TABLE "ReceivableBalance" ADD COLUMN "invoices" JSONB;
ALTER TABLE "ReceivableBalance" ADD COLUMN "dia" JSONB;
