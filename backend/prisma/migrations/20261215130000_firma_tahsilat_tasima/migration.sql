-- Cari Borçlar: firmanın Tahsilat Takibi Kokpit'ten taşınabilir (DİA'daki değerin yerine geçer)
ALTER TABLE "ReceivableFirm" ADD COLUMN "collectorOverride" TEXT;
