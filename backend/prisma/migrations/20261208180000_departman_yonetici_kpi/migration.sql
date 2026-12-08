-- Departman KPI'ları, yönetici KPI'ları, kişisel gelişim hedefi, oturma dönemi

-- CreateEnum
CREATE TYPE "DepartmentKpiSource" AS ENUM ('MANUAL', 'OFFER_COUNT', 'OFFER_CONVERSION', 'VISIT_COUNT', 'REPORT_RATE');

-- AlterTable
ALTER TABLE "PerformanceCompetency" ADD COLUMN "forLeader" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "systemHint" TEXT;

-- AlterTable
ALTER TABLE "PerformanceReview" ADD COLUMN "criteriaSet" TEXT NOT NULL DEFAULT 'EMPLOYEE';

-- AlterTable
ALTER TABLE "PerformanceSetting" ADD COLUMN "trialMode" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "DepartmentKpi" (
    "id" SERIAL NOT NULL,
    "teamId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "unit" TEXT NOT NULL,
    "direction" "KpiDirection" NOT NULL DEFAULT 'HIGHER_IS_BETTER',
    "source" "DepartmentKpiSource" NOT NULL DEFAULT 'MANUAL',
    "target" DECIMAL(14,2) NOT NULL,
    "weight" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepartmentKpi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DepartmentKpiResult" (
    "id" SERIAL NOT NULL,
    "kpiId" INTEGER NOT NULL,
    "periodId" INTEGER NOT NULL,
    "target" DECIMAL(14,2),
    "actual" DECIMAL(14,2),
    "note" TEXT,
    "enteredById" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepartmentKpiResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevelopmentGoal" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "periodId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "employeeNote" TEXT,
    "score" INTEGER,
    "managerComment" TEXT,
    "createdById" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DevelopmentGoal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DepartmentKpi_teamId_isActive_idx" ON "DepartmentKpi"("teamId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "DepartmentKpiResult_kpiId_periodId_key" ON "DepartmentKpiResult"("kpiId", "periodId");

-- CreateIndex
CREATE INDEX "DevelopmentGoal_userId_periodId_idx" ON "DevelopmentGoal"("userId", "periodId");

-- AddForeignKey
ALTER TABLE "DepartmentKpi" ADD CONSTRAINT "DepartmentKpi_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentKpiResult" ADD CONSTRAINT "DepartmentKpiResult_kpiId_fkey" FOREIGN KEY ("kpiId") REFERENCES "DepartmentKpi"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentKpiResult" ADD CONSTRAINT "DepartmentKpiResult_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "KpiPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentKpiResult" ADD CONSTRAINT "DepartmentKpiResult_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentGoal" ADD CONSTRAINT "DevelopmentGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentGoal" ADD CONSTRAINT "DevelopmentGoal_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevelopmentGoal" ADD CONSTRAINT "DevelopmentGoal_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "KpiPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Yönetici KPI'ları (Akkaş Group KPI önerisi, ağırlıklar toplamı 100).
-- Ekip yöneticileri yönetici ve öz değerlendirmede bunlarla puanlanır.
INSERT INTO "PerformanceCompetency" ("name", "description", "forManager", "forPeer", "forSelf", "forDepartment", "forLeader", "weight", "systemHint", "sortOrder", "updatedAt") VALUES
  ('Departman hedeflerinin gerçekleşmesi', 'Departman KPI''larının hedeflere göre gerçekleşmesi', false, false, false, false, true, 25, 'DEPARTMENT_KPI', 201, CURRENT_TIMESTAMP),
  ('Ekip verimliliği', 'Ekibin iş hedeflerini (rapor, ziyaret, teklif) tutturması', false, false, false, false, true, 20, 'TEAM_WORK', 202, CURRENT_TIMESTAMP),
  ('İşlerin zamanında tamamlanması', 'Departmana gelen işlerin termininde bitirilmesi', false, false, false, false, true, 15, NULL, 203, CURRENT_TIMESTAMP),
  ('Bütçe ve maliyet yönetimi', 'Bütçeye uyum ve maliyet kontrolü', false, false, false, false, true, 15, NULL, 204, CURRENT_TIMESTAMP),
  ('Ekip gelişimi', 'Ekibin yetkinlik ve kişisel gelişim hedeflerinde ilerlemesi', false, false, false, false, true, 10, NULL, 205, CURRENT_TIMESTAMP),
  ('Müşteri / iç müşteri memnuniyeti', 'Müşterilerin ve diğer departmanların memnuniyeti', false, false, false, false, true, 10, 'DEPARTMENT_RATING', 206, CURRENT_TIMESTAMP),
  ('Raporlama ve koordinasyon', 'Yönetime raporlama ve birimler arası koordinasyon', false, false, false, false, true, 5, NULL, 207, CURRENT_TIMESTAMP);

-- Ekip yöneticilerinin henüz gönderilmemiş yönetici / öz formları yönetici KPI'larına geçer
DELETE FROM "PerformanceReviewAnswer" a
USING "PerformanceReview" r
WHERE a."reviewId" = r."id" AND r."status" = 'PENDING' AND r."type" IN ('MANAGER', 'SELF')
  AND r."employeeId" IN (SELECT "managerId" FROM "Team");

UPDATE "PerformanceReview" SET "criteriaSet" = 'LEADER', "scoreScale" = 100
WHERE "status" = 'PENDING' AND "type" IN ('MANAGER', 'SELF')
  AND "employeeId" IN (SELECT "managerId" FROM "Team");
