-- İş hedefleri: günlük rapor (herkes), müşteri ziyareti ve teklif (izni olanlar)

-- AlterTable
ALTER TABLE "PerformanceSetting" ADD COLUMN "visitTargetMonthly" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN "offerTargetMonthly" INTEGER NOT NULL DEFAULT 8;
