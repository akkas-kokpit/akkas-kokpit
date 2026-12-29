-- Kıdem-İhbar: çıkış ayında kalan asgari ücret GV/DV istisnası (GİB özelgesi 13.12.2023)
ALTER TABLE "PayrollSeverancePayment" ADD COLUMN "minWageIncomeTaxLeft" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "PayrollSeverancePayment" ADD COLUMN "minWageStampLeft" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "PayrollSeverancePayment" ADD COLUMN "noticeIncomeTaxExemption" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "PayrollSeverancePayment" ADD COLUMN "noticeStampExemption" DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "PayrollSeverancePayment" ADD COLUMN "severanceStampExemption" DECIMAL(14,2) NOT NULL DEFAULT 0;
