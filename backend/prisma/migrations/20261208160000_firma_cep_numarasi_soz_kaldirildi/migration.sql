-- Kokpit'ten girilen cep numarası (Excel'deki numaranın yerine geçer)
ALTER TABLE "ReceivableFirm" ADD COLUMN "mobileOverride" TEXT;

-- Ödeme sözü takibi kaldırıldı: açık sözler kapatılır (geçmişte kalır)
UPDATE "ReceivableReminder"
SET "status" = 'CANCELLED', "closedAt" = NOW(), "closedNote" = 'Ödeme sözü takibi kaldırıldı'
WHERE "kind" = 'PROMISE' AND "status" = 'ACTIVE';
