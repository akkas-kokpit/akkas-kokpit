-- Kıdem-İhbar Hesapla: DİA'daki gibi döviz türü ve kuru (yalnız yeni tabloya sütun).
ALTER TABLE "PayrollSeverancePayment"
  ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'TL',
  ADD COLUMN "exchangeRate" DECIMAL(14,4) NOT NULL DEFAULT 1,
  ADD COLUMN "foreignGross" DECIMAL(14,2);
