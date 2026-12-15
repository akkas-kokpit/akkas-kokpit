-- Performans dönem tipi (haftalık, aylık, 3 aylık, 6 aylık, yıllık, özel)
-- ve dönem uzunluğuna göre oranlanan departman KPI hedefleri

-- CreateEnum
CREATE TYPE "KpiPeriodType" AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'CUSTOM');

-- AlterTable: mevcut dönemler aylık açılmıştı
ALTER TABLE "KpiPeriod" ADD COLUMN "type" "KpiPeriodType" NOT NULL DEFAULT 'MONTHLY';

-- AlterTable
ALTER TABLE "PerformanceSetting" ADD COLUMN "periodType" "KpiPeriodType" NOT NULL DEFAULT 'MONTHLY';

-- AlterTable
ALTER TABLE "DepartmentKpi" ADD COLUMN "scaleTarget" BOOLEAN NOT NULL DEFAULT false;

-- Adet gibi biriken hedefler oranlanır; oran (%), puan, ortalama süre (saat, gün)
-- ve maliyet (TL) hedefleri oranlanmaz. Eğitim saati aylık toplam olduğu için oranlanır.
UPDATE "DepartmentKpi"
SET "scaleTarget" = true
WHERE lower(trim("unit")) NOT IN ('%', 'puan', 'saat', 'gün', 'dk', 'dakika', 'tl', '₺')
   OR ("name" = 'Eğitim' AND lower(trim("unit")) = 'saat');
