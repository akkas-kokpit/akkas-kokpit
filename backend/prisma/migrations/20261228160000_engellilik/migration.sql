-- Engellilik: sağlık kurulu raporundaki oran ve tarihler, bakmakla yükümlü engelli yakını
ALTER TABLE "PayrollPersonnelCard" ADD COLUMN "disabilityRate" INTEGER;
ALTER TABLE "PayrollPersonnelCard" ADD COLUMN "disabilityReportDate" DATE;
ALTER TABLE "PayrollPersonnelCard" ADD COLUMN "disabilityReportUntil" DATE;
ALTER TABLE "PayrollPersonnelCard" ADD COLUMN "dependentDisabilityDegree" INTEGER NOT NULL DEFAULT 0;
