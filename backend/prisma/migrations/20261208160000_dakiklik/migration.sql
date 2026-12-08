-- Dakiklik: geç kalınan günler karnede ayrı bir bileşen olarak puanı etkiler

-- AlterTable
ALTER TABLE "PerformanceSetting" ADD COLUMN "punctualityWeight" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN "latePenaltyPerDay" INTEGER NOT NULL DEFAULT 10;

-- Ağırlıklar hâlâ varsayılansa (40/40/20/0) dakiklik %10'u, şimdilik verisi
-- gelmeyen KPI hedefleri payından alınır: 30/40/20/0/10.
UPDATE "PerformanceSetting" SET "kpiWeight" = 30
WHERE "kpiWeight" = 40 AND "managerWeight" = 40 AND "peerWeight" = 20 AND "selfWeight" = 0;

-- Ağırlıklar değiştirilmişse toplam 100'de kalsın diye dakiklik %0 başlar;
-- Performans Yönetimi > Yönetim > Karne ayarları'ndan verilir.
UPDATE "PerformanceSetting" SET "punctualityWeight" = 0
WHERE "kpiWeight" + "managerWeight" + "peerWeight" + "selfWeight" >= 100;
