-- KPI'lar sistemden: kriterlere otomatik kaynak, yönetici formunda sistem puanı,
-- kişisel KPI'lar ve talepler kaynaklı KPI'lar

-- AlterEnum
ALTER TYPE "DepartmentKpiSource" ADD VALUE 'TASK_DONE_COUNT';
ALTER TYPE "DepartmentKpiSource" ADD VALUE 'TASK_ON_TIME_RATE';

-- AlterTable
ALTER TABLE "PerformanceReviewAnswer" ADD COLUMN "autoScore" DECIMAL(5,1);

-- CreateTable
CREATE TABLE "PersonalKpi" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "unit" TEXT NOT NULL,
    "direction" "KpiDirection" NOT NULL DEFAULT 'HIGHER_IS_BETTER',
    "source" "DepartmentKpiSource" NOT NULL DEFAULT 'MANUAL',
    "target" DECIMAL(14,2) NOT NULL,
    "scaleTarget" BOOLEAN NOT NULL DEFAULT false,
    "weight" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonalKpi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalKpiResult" (
    "id" SERIAL NOT NULL,
    "kpiId" INTEGER NOT NULL,
    "periodId" INTEGER NOT NULL,
    "target" DECIMAL(14,2),
    "actual" DECIMAL(14,2),
    "note" TEXT,
    "enteredById" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonalKpiResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PersonalKpi_userId_isActive_idx" ON "PersonalKpi"("userId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalKpiResult_kpiId_periodId_key" ON "PersonalKpiResult"("kpiId", "periodId");

-- AddForeignKey
ALTER TABLE "PersonalKpi" ADD CONSTRAINT "PersonalKpi_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalKpi" ADD CONSTRAINT "PersonalKpi_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalKpiResult" ADD CONSTRAINT "PersonalKpiResult_kpiId_fkey" FOREIGN KEY ("kpiId") REFERENCES "PersonalKpi"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalKpiResult" ADD CONSTRAINT "PersonalKpiResult_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "KpiPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalKpiResult" ADD CONSTRAINT "PersonalKpiResult_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Ortak ve yönetici KPI'larını sistem kaynaklarına bağla (elle bağlanmış olanlara dokunulmaz).
-- Kaynağı olmayanları (inisiyatif, bütçe) yönetici puanlar.
UPDATE "PerformanceCompetency" AS c
SET "systemHint" = m.source
FROM (VALUES
  ('İş tamamlama oranı', 'TASK_COMPLETION'),
  ('İş kalitesi', 'TASK_QUALITY'),
  ('Verimlilik', 'WORK_TARGETS'),
  ('Sorumluluk ve takip', 'TASK_ON_TIME'),
  ('Ekip çalışması', 'PEER_RATING'),
  ('Raporlama ve iletişim', 'REPORT_RATE'),
  ('İşlerin zamanında tamamlanması', 'TEAM_TASK_ON_TIME'),
  ('Ekip gelişimi', 'TEAM_DEVELOPMENT'),
  ('Raporlama ve koordinasyon', 'REPORT_RATE')
) AS m(name, source)
WHERE c."name" = m.name AND c."systemHint" IS NULL;

-- Verimlilik artık iş hedeflerinden ölçülüyor (açıklama değiştirilmediyse güncellenir)
UPDATE "PerformanceCompetency"
SET "description" = 'İş hedeflerinin gerçekleşmesi (günlük rapor, ziyaret, teklif)'
WHERE "name" = 'Verimlilik' AND "description" = 'Harcanan süre / planlanan süre';
