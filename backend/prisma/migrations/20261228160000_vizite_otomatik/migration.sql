-- SGK Vizite: raporların otomatik çekimi (şifre utils/crypto ile şifreli)
ALTER TABLE "PayrollSgkWorkplace" ADD COLUMN "viziteKullaniciAdi" TEXT;
ALTER TABLE "PayrollSgkWorkplace" ADD COLUMN "viziteSifreEnc" TEXT;
ALTER TABLE "PayrollSgkWorkplace" ADD COLUMN "viziteOtomatik" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PayrollSgkWorkplace" ADD COLUMN "viziteOtomatikAcanId" INTEGER;
ALTER TABLE "PayrollSgkWorkplace" ADD COLUMN "viziteSonCekim" TIMESTAMP(3);
ALTER TABLE "PayrollSgkWorkplace" ADD COLUMN "viziteSonSonuc" TEXT;
ALTER TABLE "PayrollSgkWorkplace" ADD COLUMN "viziteSonHata" TEXT;
