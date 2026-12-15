-- DİA ayrıntılı listesindeki vadesi geçmiş faturalardan çıkarılan bilgiler
ALTER TABLE "ReceivableBalance" ADD COLUMN "oldestUnpaid" DATE;
ALTER TABLE "ReceivableBalance" ADD COLUMN "openInvoices" INTEGER;
ALTER TABLE "ReceivableBalance" ADD COLUMN "invoiceMonthly" DECIMAL(16,2);
ALTER TABLE "ReceivableBalance" ADD COLUMN "carryOver" BOOLEAN NOT NULL DEFAULT false;
