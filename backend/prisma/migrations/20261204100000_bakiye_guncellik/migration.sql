-- Cari Borçlar: son yüklemede olmayan firmalar düşmez, eski bakiyesiyle taşınır;
-- her bakiyenin okunduğu tarih ve bir önceki bakiyesi saklanır.
ALTER TABLE "ReceivableBalance" ADD COLUMN "missing" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ReceivableBalance" ADD COLUMN "seenAt" TIMESTAMP(3);
ALTER TABLE "ReceivableBalance" ADD COLUMN "prevBalance" DECIMAL(16,2);
ALTER TABLE "ReceivableBalance" ADD COLUMN "isNew" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ReceivableBalance" ADD COLUMN "confirmedAt" TIMESTAMP(3);
