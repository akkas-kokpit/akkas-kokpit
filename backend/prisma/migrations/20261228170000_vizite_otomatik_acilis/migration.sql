-- Otomatik çekim açıldığı gün başlamaz: ilk çekim ertesi sabah
ALTER TABLE "PayrollSgkWorkplace" ADD COLUMN "viziteOtomatikAcilis" TIMESTAMP(3);
