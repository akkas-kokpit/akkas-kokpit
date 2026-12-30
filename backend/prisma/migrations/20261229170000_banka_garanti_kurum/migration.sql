-- Banka maaş dosyası (Garanti BBVA): firmanın kurum kodu, ödeme şubesi ve hesap no
ALTER TABLE "PayrollWorkplace" ADD COLUMN "bankCorporateCode" TEXT;
ALTER TABLE "PayrollWorkplace" ADD COLUMN "bankBranchCode" TEXT;
ALTER TABLE "PayrollWorkplace" ADD COLUMN "bankAccountNo" TEXT;
